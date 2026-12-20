package sd;

import com.sun.source.util.JavacTask;
import gumtree.spoon.AstComparator;
import gumtree.spoon.diff.operations.DeleteOperation;
import gumtree.spoon.diff.operations.InsertOperation;
import gumtree.spoon.diff.operations.MoveOperation;
import gumtree.spoon.diff.operations.Operation;
import gumtree.spoon.diff.operations.UpdateOperation;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.URI;
import java.util.LinkedHashSet;
import java.util.List;
import javax.tools.Diagnostic;
import javax.tools.DiagnosticCollector;
import javax.tools.JavaFileObject;
import javax.tools.SimpleJavaFileObject;
import javax.tools.ToolProvider;
import spoon.reflect.declaration.CtElement;
import spoon.reflect.declaration.CtNamedElement;
import spoon.reflect.declaration.CtPackage;
import spoon.reflect.declaration.CtType;
import spoon.reflect.factory.Factory;

record Change(String kind, String label, Range before, Range after) {
    record Range(int start, int end, int line, int endLine) {}

    static List<Change> analyze(String before, String after) {
        checkSyntax(before, after);
        var parser = new AstComparator(true) {
            @Override
            protected Factory createFactory() {
                Factory factory = super.createFactory();
                factory.getEnvironment().setComplianceLevel(Math.min(Runtime.version().feature(), 25));
                return factory;
            }
        };
        var diff = parser.compare(before, after);
        var changes = new LinkedHashSet<Change>();
        for (var operation : diff.getRootOperations()) {
            if (!(operation.getSrcNode() instanceof CtPackage)) {
                changes.add(convert(operation, before, after));
            }
        }
        // Package roots lack source spans. Keep their top-level declarations and edits inside moves.
        for (var operation : diff.getAllOperations()) {
            if (operation instanceof MoveOperation || operation instanceof UpdateOperation
                    || operation.getSrcNode() instanceof CtType<?> type && type.isTopLevel()) {
                changes.add(convert(operation, before, after));
            }
        }
        if (changes.isEmpty()) {
            for (var operation : diff.getRootOperations()) changes.add(convert(operation, before, after));
        }
        return List.copyOf(changes);
    }

    // Spoon can recover malformed syntax into a partial tree without reporting failure.
    private static void checkSyntax(String before, String after) {
        var compiler = ToolProvider.getSystemJavaCompiler();
        var diagnostics = new DiagnosticCollector<JavaFileObject>();
        try (var manager = compiler.getStandardFileManager(diagnostics, null, null)) {
            var sources = List.of(source("Before.java", before), source("After.java", after));
            var task = (JavacTask) compiler.getTask(null, manager, diagnostics, List.of("-proc:none"), null, sources);
            task.parse();
            if (diagnostics.getDiagnostics().stream().anyMatch(d -> d.getKind() == Diagnostic.Kind.ERROR)) {
                throw new IllegalArgumentException("Java 구문 오류");
            }
        } catch (IOException e) {
            throw new UncheckedIOException(e);
        }
    }

    private static JavaFileObject source(String name, String content) {
        return new SimpleJavaFileObject(URI.create("string:///" + name), JavaFileObject.Kind.SOURCE) {
            @Override
            public CharSequence getCharContent(boolean ignoreEncodingErrors) {
                return content;
            }
        };
    }

    private static Change convert(Operation<?> operation, String before, String after) {
        String kind = switch (operation) {
            case InsertOperation ignored -> "insert";
            case DeleteOperation ignored -> "delete";
            case MoveOperation ignored -> "move";
            case UpdateOperation ignored -> "update";
            default -> throw new IllegalArgumentException();
        };
        var node = operation.getSrcNode();
        var destination = operation.getDstNode();
        String label = operation.getAction().getNode().getType().name;
        if (node instanceof CtNamedElement named) {
            label += " " + named.getSimpleName();
            if (destination instanceof CtNamedElement target && !named.getSimpleName().equals(target.getSimpleName())) {
                label += " → " + target.getSimpleName();
            }
        } else if (node != null && node.isParentInitialized()) {
            var owner = node.getParent(CtNamedElement.class);
            if (owner != null) label += " / " + owner.getSimpleName();
        }
        if (operation instanceof UpdateOperation && node != null && node.isParentInitialized()) {
            var moved = node.getParent(element -> Boolean.TRUE.equals(element.getMetadata("isMoved")));
            if (moved != null) label += " (이동 중 수정)";
        }
        if (operation instanceof InsertOperation) return new Change(kind, label, null, range(node, after));
        return new Change(kind, label, range(node, before), range(destination, after));
    }

    private static Range range(CtElement node, String source) {
        if (node == null || !node.getPosition().isValidPosition()) return null;
        var position = node.getPosition();
        int start = position.getSourceStart();
        int end = position.getSourceEnd() + 1;
        if (start < 0 || end <= start || end > source.length()) return null;
        return new Range(start, end, position.getLine(), position.getEndLine());
    }
}

package sd;

import gumtree.spoon.AstComparator;
import gumtree.spoon.diff.operations.DeleteOperation;
import gumtree.spoon.diff.operations.InsertOperation;
import gumtree.spoon.diff.operations.MoveOperation;
import gumtree.spoon.diff.operations.Operation;
import gumtree.spoon.diff.operations.UpdateOperation;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import spoon.reflect.declaration.CtExecutable;
import spoon.reflect.declaration.CtField;
import spoon.reflect.declaration.CtElement;
import spoon.reflect.declaration.CtNamedElement;
import spoon.reflect.declaration.CtPackage;
import spoon.reflect.declaration.CtType;
import spoon.reflect.factory.Factory;
import sd.Change.Range;

record JavaChanges(String before, String after) {
    List<Change> analyze() {
        JavaSyntax.validate(before, after);
        var diff = parser().compare(before, after);
        var changes = new LinkedHashSet<Change>();
        for (var operation : diff.getRootOperations()) {
            if (!(operation.getSrcNode() instanceof CtPackage)) changes.add(describe(operation));
        }
        // Package roots lack source spans. Keep their declarations and edits inside moves.
        for (var operation : diff.getAllOperations()) {
            if (isSignificant(operation)) changes.add(describe(operation));
        }
        if (changes.isEmpty()) {
            for (var operation : diff.getRootOperations()) changes.add(describe(operation));
        }
        return List.copyOf(changes);
    }

    private static boolean isSignificant(Operation<?> operation) {
        return operation instanceof MoveOperation || operation instanceof UpdateOperation
                || operation.getSrcNode() instanceof CtType<?> type && type.isTopLevel();
    }

    private static AstComparator parser() {
        return new AstComparator(true) {
            @Override
            protected Factory createFactory() {
                Factory factory = super.createFactory();
                factory.getEnvironment().setComplianceLevel(Math.min(Runtime.version().feature(), 25));
                return factory;
            }
        };
    }

    private Change describe(Operation<?> operation) {
        String kind = kindOf(operation);
        String label = labelOf(operation);
        var node = operation.getSrcNode();
        var destination = operation.getDstNode();
        String type = operation.getAction().getNode().getType().name.toLowerCase(Locale.ROOT);
        if (operation instanceof InsertOperation) {
            return new Change(kind, label, null, range(node, after), type, symbolOf(node));
        }
        return new Change(kind, label, range(node, before), range(destination, after),
                type, symbolOf(destination == null ? node : destination));
    }

    private static String symbolOf(CtElement element) {
        for (var current = element; current != null; current = current.isParentInitialized() ? current.getParent() : null) {
            if (current instanceof CtType<?> type) return type.getQualifiedName();
            if (current instanceof CtExecutable<?> executable && current instanceof CtNamedElement) {
                return qualify(current, executable.getSignature());
            }
            if (current instanceof CtField<?> field) return qualify(current, field.getSimpleName());
        }
        return null;
    }

    private static String qualify(CtElement member, String name) {
        var type = member.isParentInitialized() ? member.getParent(CtType.class) : null;
        return type == null ? name : type.getQualifiedName() + "." + name;
    }

    private static String kindOf(Operation<?> operation) {
        return switch (operation) {
            case InsertOperation ignored -> "insert";
            case DeleteOperation ignored -> "delete";
            case MoveOperation ignored -> "move";
            case UpdateOperation ignored -> "update";
            default -> throw new IllegalArgumentException();
        };
    }

    private static String labelOf(Operation<?> operation) {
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
        return label;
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

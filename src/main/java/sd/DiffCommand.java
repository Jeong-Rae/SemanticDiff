package sd;

import java.io.IOException;
import java.io.PrintStream;
import java.nio.file.Path;
import java.util.Arrays;
import java.util.List;

record DiffCommand(Path directory, PrintStream out, PrintStream err) {
    int run(String... args) {
        if (List.of(List.of("--help"), List.of("diff", "--help")).contains(Arrays.asList(args))) {
            out.print(DiffOptions.HELP);
            return 0;
        }
        DiffOptions options;
        try {
            options = DiffOptions.parse(args);
        } catch (IllegalArgumentException e) {
            err.println("sd: " + e.getMessage() + "\nSee sd diff --help");
            return 2;
        }
        try {
            var repository = GitRepository.open(directory);
            var changes = repository.changes(options.base(), directory, options.paths());
            if (options.quiet() && !options.filtered()) return changes.isEmpty() ? 0 : 1;
            var report = DiffReport.collect(new ReviewSession(repository), changes, options);
            if (!options.quiet()) new DiffPrinter(options, out).print(report);
            return options.exitCode() && !report.files().isEmpty() ? 1 : 0;
        } catch (IOException e) {
            err.println("sd: " + e.getMessage());
            return 3;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            err.println("sd: interrupted");
            return 4;
        } catch (RuntimeException e) {
            err.println("sd: diff failed: " + e);
            return 4;
        }
    }
}

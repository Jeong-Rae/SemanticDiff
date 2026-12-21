package sd;

import java.util.ArrayList;
import java.util.List;
import java.util.Set;

record DiffOptions(ComparisonBase base, List<String> paths, Level level, Set<String> kinds, String symbol,
                   int context, boolean includeFormat, boolean json, boolean color, boolean quiet, boolean exitCode) {
    enum Level { NAMES, STAT, SUMMARY, DETAIL }

    static final String HELP = """
            sd                              Start the review server
            sd diff [HEAD | --cached | --staged] [options] [-- <pathspec>...]
              --name-only | --stat | --summary    Default: semantic detail
              --json                              Schema version 1
              --kind insert,update,move,delete    Match any listed operation
              --symbol NAME                       Qualified name or signature, e.g. A.run
              -U<n> | --unified=<n>               Context lines (default 3)
              --include-format                    Include indentation changes
              --color auto|always|never           Text output only
              --exit-code | --quiet               Exit 1 for matches, quiet suppresses output
            """;

    static DiffOptions parse(String[] args) {
        if (!args[0].equals("diff")) throw new IllegalArgumentException("Expected sd diff");
        ComparisonBase base = null;
        Level level = null;
        var paths = new ArrayList<String>();
        var kinds = new java.util.HashSet<String>();
        String symbol = null;
        int context = 3;
        boolean json = false, quiet = false, exit = false, format = false;
        boolean color = System.console() != null && System.getenv("NO_COLOR") == null;
        for (int i = 1; i < args.length; i++) {
            String arg = args[i];
            if (arg.equals("--")) {
                while (++i < args.length) paths.add(args[i]);
                break;
            }
            if (arg.equals("--kind") || arg.equals("--symbol") || arg.equals("--color")
                    || arg.equals("--unified") || arg.equals("-U")) {
                if (++i == args.length || args[i].startsWith("-") || args[i].isBlank())
                    throw new IllegalArgumentException("Missing value for " + arg);
                arg += (arg.equals("-U") ? "" : "=") + args[i];
            }
            if (arg.startsWith("-U")) arg = "--unified=" + arg.substring(2);
            String[] parts = arg.split("=", 2);
            String option = parts[0];
            if (parts.length == 2) {
                String value = parts[1];
                if (value.isBlank()) throw new IllegalArgumentException("Missing value for " + option);
                switch (option) {
                    case "--kind" -> {
                        for (String kind : value.split(",", -1)) {
                            if (!Set.of("insert", "update", "move", "delete", "format").contains(kind))
                                throw new IllegalArgumentException("Unknown kind: " + kind);
                            kinds.add(kind);
                        }
                    }
                    case "--symbol" -> symbol = value;
                    case "--unified" -> {
                        context = Integer.parseInt(value);
                        if (context < 0) throw new IllegalArgumentException("Context must be nonnegative");
                    }
                    case "--color" -> color = switch (value) {
                        case "auto" -> System.console() != null && System.getenv("NO_COLOR") == null;
                        case "always" -> true;
                        case "never" -> false;
                        default -> throw new IllegalArgumentException("Unknown color mode: " + value);
                    };
                    default -> throw new IllegalArgumentException("Unknown option: " + arg);
                }
                continue;
            }
            switch (arg) {
                case "HEAD", "--cached", "--staged" -> {
                    if (base != null) throw new IllegalArgumentException("Select one comparison");
                    base = arg.equals("HEAD") ? ComparisonBase.HEAD : ComparisonBase.STAGED;
                }
                case "--name-only", "--stat", "--summary" -> {
                    if (level != null) throw new IllegalArgumentException("Select one output level");
                    level = switch (arg) {
                        case "--name-only" -> Level.NAMES;
                        case "--stat" -> Level.STAT;
                        default -> Level.SUMMARY;
                    };
                }
                case "--include-format" -> format = true;
                case "--quiet" -> quiet = true;
                case "--json" -> json = true;
                case "--exit-code" -> exit = true;
                default -> throw new IllegalArgumentException("Unexpected argument: " + arg + " (use -- before paths)");
            }
        }
        return new DiffOptions(base == null ? ComparisonBase.WORK : base, List.copyOf(paths),
                level == null ? Level.DETAIL : level, Set.copyOf(kinds), symbol, context,
                format || kinds.contains("format"), json, color && !json, quiet, quiet || exit);
    }

    boolean filtered() { return symbol != null || !kinds.isEmpty(); }

    boolean matches(String kind, String name) {
        if (!kinds.isEmpty() && !kinds.contains(kind)) return false;
        if (symbol == null) return true;
        if (name == null) return false;
        int params = name.indexOf('(');
        String candidate = params < 0 || symbol.contains("(") ? name : name.substring(0, params);
        return candidate.equals(symbol) || candidate.endsWith("." + symbol);
    }
}

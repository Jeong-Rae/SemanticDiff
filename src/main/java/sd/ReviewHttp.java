package sd;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.sun.net.httpserver.HttpExchange;
import java.io.IOException;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

record ReviewHttp(ReviewSession session, String prefix) {
    private static final Gson JSON = new GsonBuilder().serializeNulls().create();

    void redirect(HttpExchange exchange) throws IOException {
        try (exchange) {
            if (!exchange.getRequestURI().getRawPath().equals("/")) {
                exchange.sendResponseHeaders(404, -1);
                return;
            }
            if (!exchange.getRequestMethod().equals("GET") && !exchange.getRequestMethod().equals("HEAD")) {
                exchange.getResponseHeaders().set("Allow", "GET, HEAD");
                exchange.sendResponseHeaders(405, -1);
                return;
            }
            exchange.getResponseHeaders().set("Cache-Control", "no-store");
            exchange.getResponseHeaders().set("Location", prefix);
            exchange.sendResponseHeaders(302, -1);
        }
    }

    void handle(HttpExchange exchange) throws IOException {
        try (exchange) {
            setPageHeaders(exchange);
            if (!exchange.getRequestMethod().equals("GET")) {
                exchange.sendResponseHeaders(405, -1);
                return;
            }
            String path = exchange.getRequestURI().getPath().substring(prefix.length());
            if (path.startsWith("api/")) api(exchange, path);
            else asset(exchange, path);
        }
    }

    private static void setPageHeaders(HttpExchange exchange) {
        exchange.getResponseHeaders().set("Cache-Control", "no-store");
        exchange.getResponseHeaders().set("Referrer-Policy", "no-referrer");
        exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        exchange.getResponseHeaders().set("Content-Security-Policy",
                "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'");
    }

    private void api(HttpExchange exchange, String path) throws IOException {
        int status = 200;
        Object body;
        try {
            var query = parseQuery(exchange.getRequestURI().getRawQuery());
            var base = ComparisonBase.parse(query.getOrDefault("base", "work"));
            body = switch (path) {
                case "api/files" -> session.listFiles(base);
                case "api/diff" -> session.openFile(base, query.get("id"), query.get("token"));
                default -> throw new IllegalArgumentException("요청 경로를 확인해 주세요.");
            };
        } catch (IllegalArgumentException e) {
            status = 400;
            body = Map.of("error", "비교 기준과 변경 파일을 다시 확인해 주세요.");
        } catch (Exception e) {
            status = 500;
            body = Map.of("error", "변경 내용을 읽지 못했습니다. 저장소 상태를 확인해 주세요.");
            e.printStackTrace();
        }
        send(exchange, status, "application/json", JSON.toJson(body).getBytes(StandardCharsets.UTF_8));
    }

    private static Map<String, String> parseQuery(String raw) {
        var query = new HashMap<String, String>();
        if (raw == null) return query;
        for (String pair : raw.split("&")) {
            String[] parts = pair.split("=", 2);
            if (parts.length == 2) query.put(parts[0], URLDecoder.decode(parts[1], StandardCharsets.UTF_8));
        }
        return query;
    }

    private static void asset(HttpExchange exchange, String path) throws IOException {
        if (path.isEmpty()) path = "index.html";
        if (!path.equals("index.html") && !path.matches("assets/[a-zA-Z0-9_.-]+")) {
            exchange.sendResponseHeaders(404, -1);
            return;
        }
        var resource = ReviewHttp.class.getResource("/" + path);
        if (resource == null) {
            exchange.sendResponseHeaders(404, -1);
            return;
        }
        String type = switch (path.substring(path.lastIndexOf('.') + 1)) {
            case "js" -> "text/javascript";
            case "css" -> "text/css";
            default -> "text/html";
        };
        try (var stream = resource.openStream()) {
            send(exchange, 200, type, stream.readAllBytes());
        }
    }

    private static void send(HttpExchange exchange, int status, String type, byte[] data) throws IOException {
        exchange.getResponseHeaders().set("Content-Type", type + "; charset=utf-8");
        exchange.sendResponseHeaders(status, data.length);
        exchange.getResponseBody().write(data);
    }
}

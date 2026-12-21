package sd;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Path;
import java.util.UUID;
import java.util.concurrent.Executors;

public final class Main {
    public static void main(String[] args) throws IOException, InterruptedException {
        if (args.length > 0) {
            System.exit(new DiffCommand(Path.of("."), System.out, System.err).run(args));
            return;
        }
        var session = new ReviewSession(GitRepository.open(Path.of(".")));
        var http = new ReviewHttp(session, "/" + UUID.randomUUID() + "/");
        int port = startServer(http, configuredPort());
        Thread.startVirtualThread(session::warmUp);
        System.out.println("sd  http://127.0.0.1:" + port + http.prefix());
        CodespacesForwarding.start(port);
    }

    private static int configuredPort() {
        String port = System.getenv("SD_PORT");
        return port == null || port.isBlank() ? 39399 : Integer.parseInt(port);
    }

    private static int startServer(ReviewHttp http, int port) throws IOException {
        var server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        server.createContext("/", http::redirect);
        server.createContext(http.prefix(), http::handle);
        server.setExecutor(Executors.newFixedThreadPool(4));
        server.start();
        return server.getAddress().getPort();
    }
}

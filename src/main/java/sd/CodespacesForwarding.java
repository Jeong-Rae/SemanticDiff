package sd;

import static java.nio.charset.StandardCharsets.UTF_8;

import java.io.IOException;

record CodespacesForwarding(String codespace, String domain, int port) {
    static void start(int port) {
        String codespace = System.getenv("CODESPACE_NAME");
        String domain = System.getenv("GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN");
        if (codespace == null || codespace.isBlank() || domain == null || domain.isBlank()) return;
        Thread.startVirtualThread(new CodespacesForwarding(codespace, domain, port)::forward);
    }

    private void forward() {
        try {
            monitor(startTunnel());
        } catch (IOException e) {
            System.err.println("Codespaces 포트 전달을 시작하지 못했습니다. gh 설치 및 실행 상태를 확인해 주세요.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        }
    }

    private Process startTunnel() throws IOException, InterruptedException {
        var command = new ProcessBuilder("gh", "codespace", "ports", "forward", port + ":0", "-c", codespace)
                .redirectErrorStream(true);
        String user = System.getenv("GITHUB_USER");
        if (user != null && !user.isBlank()) {
            var credentials = new ProcessBuilder("gh", "auth", "token", "--user", user)
                    .redirectError(ProcessBuilder.Redirect.DISCARD).start();
            String token = new String(credentials.getInputStream().readAllBytes(), UTF_8).strip();
            if (credentials.waitFor() == 0 && !token.isEmpty()) {
                command.environment().put("GH_TOKEN", token);
            }
        }
        return command.start();
    }

    private void monitor(Process tunnel) throws IOException, InterruptedException {
        var cleanup = new Thread(tunnel::destroy);
        Runtime.getRuntime().addShutdownHook(cleanup);
        try (var output = tunnel.inputReader()) {
            for (String line; (line = output.readLine()) != null;) {
                if (line.startsWith("Forwarding ports:")) {
                    System.out.printf("Codespaces  https://%s-%d.%s/%n", codespace, port, domain);
                } else {
                    System.err.println(line);
                }
            }
            System.err.printf("Codespaces 포트 전달이 종료되었습니다 (gh 종료 코드 %d).%n", tunnel.waitFor());
        } finally {
            tunnel.destroy();
            Runtime.getRuntime().removeShutdownHook(cleanup);
        }
    }
}

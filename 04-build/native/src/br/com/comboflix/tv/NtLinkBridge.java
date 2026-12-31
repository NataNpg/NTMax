package br.com.comboflix.tv;

import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.security.SecureRandom;
import java.util.Enumeration;
import java.util.Locale;

// Ponte do QR na TV: abre uma pagina local na rede Wi-Fi onde o celular cola o link
// da lista M3U; o texto recebido vai para o window.__ntLink(...) do WebView.
public class NtLinkBridge {
    private static final String TAG = "NTMax";
    private static final int MAX_BODY = 512 * 1024;

    private final WebView web;
    private ServerSocket server;
    private volatile boolean running;
    private String token = "";

    public NtLinkBridge(WebView web) {
        this.web = web;
    }

    @JavascriptInterface
    public synchronized String start() {
        JSONObject out = new JSONObject();
        try {
            stopLocked();
            String ip = lanIp();
            if (ip == null) {
                out.put("ok", false);
                out.put("error", "sem_rede");
                return out.toString();
            }
            byte[] tb = new byte[16];
            new SecureRandom().nextBytes(tb);
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < tb.length; i++) sb.append(String.format(Locale.US, "%02x", tb[i] & 0xff));
            token = sb.toString();
            ServerSocket ss = new ServerSocket(0);
            ss.setReuseAddress(true);
            server = ss;
            running = true;
            Thread t = new Thread(new Runnable() {
                public void run() { acceptLoop(); }
            }, "NtLinkBridge");
            t.setDaemon(true);
            t.start();
            out.put("ok", true);
            out.put("url", "http://" + ip + ":" + ss.getLocalPort() + "/" + token);
            Log.i(TAG, "[NTMax] link bridge on port " + ss.getLocalPort());
            return out.toString();
        } catch (Exception e) {
            Log.i(TAG, "[NTMax] link bridge start failed " + e.getClass().getSimpleName());
            stopLocked();
            try {
                out.put("ok", false);
                out.put("error", "falha");
            } catch (Exception ignored) {}
            return out.toString();
        }
    }

    @JavascriptInterface
    public synchronized void stop() {
        stopLocked();
    }

    private void stopLocked() {
        boolean was = running || server != null;
        running = false;
        ServerSocket ss = server;
        server = null;
        if (ss != null) {
            try { ss.close(); } catch (IOException ignored) {}
        }
        if (was) Log.i(TAG, "[NTMax] link bridge off");
    }

    private void acceptLoop() {
        while (running) {
            ServerSocket ss = server;
            if (ss == null) break;
            final Socket cs;
            try {
                cs = ss.accept();
            } catch (Exception e) {
                if (running) Log.i(TAG, "[NTMax] link bridge accept err " + e.getClass().getSimpleName());
                else break;
                continue;
            }
            Thread t = new Thread(new Runnable() {
                public void run() { serve(cs); }
            }, "NtLinkConn");
            t.setDaemon(true);
            t.start();
        }
    }

    private void serve(Socket s) {
        try {
            s.setSoTimeout(10000);
            InputStream in = new BufferedInputStream(s.getInputStream());
            String head = readHead(in);
            if (head == null) return;
            String[] lines = head.split("\r\n");
            String[] rl = lines[0].split(" ");
            if (rl.length < 2) { respond(s, 400, pageMsg("Pedido invalido", "Nao foi possivel entender o pedido.")); return; }
            String method = rl[0].toUpperCase(Locale.US);
            String path = rl[1];
            int q = path.indexOf('?');
            if (q >= 0) path = path.substring(0, q);
            String base = "/" + token;
            if (!(path.equals(base) || path.equals(base + "/"))) {
                respond(s, 404, pageMsg("NTMax", "Endereco expirado. Leia o QR Code de novo na TV."));
                return;
            }
            if ("GET".equals(method)) {
                respond(s, 200, pageForm(token, ""));
                return;
            }
            if ("POST".equals(method)) {
                int len = 0;
                for (int i = 1; i < lines.length; i++) {
                    int c = lines[i].indexOf(':');
                    if (c > 0 && lines[i].substring(0, c).trim().equalsIgnoreCase("Content-Length")) {
                        try { len = Integer.parseInt(lines[i].substring(c + 1).trim()); } catch (Exception ignored) {}
                    }
                }
                if (len > MAX_BODY) { respond(s, 413, pageForm(token, "Texto muito grande para a TV. Envie so o link da lista.")); return; }
                byte[] body = readBody(in, Math.max(0, len));
                String link = formField(body, "link");
                String fSrv = formField(body, "server");
                String fUsr = formField(body, "user");
                String fPsw = formField(body, "pass");
                boolean hasX = fSrv != null || fUsr != null || fPsw != null;
                if (link != null && link.trim().length() > 0) {
                    link = link.trim();
                    deliver(link);
                    respond(s, 200, pageOk());
                    return;
                }
                if (hasX) {
                    String srv = fSrv == null ? "" : fSrv.trim();
                    String usr = fUsr == null ? "" : fUsr.trim();
                    String psw = fPsw == null ? "" : fPsw;
                    if (srv.length() == 0 || usr.length() == 0 || psw.trim().length() == 0) {
                        respond(s, 400, pageForm(token, "Preencha servidor, usuario e senha do Xtream antes de enviar."));
                        return;
                    }
                    deliverXtream(srv, usr, psw);
                    respond(s, 200, pageOk());
                    return;
                }
                respond(s, 400, pageForm(token, "Cole o link da lista M3U antes de enviar."));
                return;
            }
            respond(s, 405, pageMsg("Metodo nao permitido", "Use o formulario da pagina."));
        } catch (Exception e) {
            Log.i(TAG, "[NTMax] link bridge conn err " + e.getClass().getSimpleName());
        } finally {
            try { s.close(); } catch (IOException ignored) {}
        }
    }

    private void deliver(String link) {
        Log.i(TAG, "[NTMax] link received from phone len=" + link.length());
        if (web == null) return;
        final String js = "window.__ntLink&&window.__ntLink(" + jsQuote(link) + ")";
        web.post(new Runnable() {
            public void run() {
                try {
                    web.evaluateJavascript(js, null);
                } catch (Exception e) {
                    Log.i(TAG, "[NTMax] link deliver err " + e.getClass().getSimpleName());
                }
            }
        });
    }

    private void deliverXtream(String server, String user, String pass) {
        String host = "invalido";
        try { host = new java.net.URL(server).getHost(); } catch (Exception ignored) {}
        Log.i(TAG, "[NTMax] xtream received from phone host=" + host);
        if (web == null) return;
        final String js = "window.__ntXtream&&window.__ntXtream(" + jsQuote(server) + "," + jsQuote(user) + "," + jsQuote(pass) + ")";
        web.post(new Runnable() {
            public void run() {
                try {
                    web.evaluateJavascript(js, null);
                } catch (Exception e) {
                    Log.i(TAG, "[NTMax] xtream deliver err " + e.getClass().getSimpleName());
                }
            }
        });
    }

    private static String jsQuote(String s) {
        return JSONObject.quote(s == null ? "" : s).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
    }

    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int b, state = 0;
        while ((b = in.read()) != -1) {
            buf.write(b);
            if (buf.size() > 16384) return null;
            if ((state == 0 || state == 2) && b == '\r') state++;
            else if ((state == 1 || state == 3) && b == '\n') {
                state++;
                if (state == 4) break;
            } else state = (b == '\r') ? 1 : 0;
        }
        if (buf.size() == 0) return null;
        return new String(buf.toByteArray(), "UTF-8");
    }

    private static byte[] readBody(InputStream in, int len) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int left = len;
        while (left > 0) {
            int n = in.read(buf, 0, Math.min(buf.length, left));
            if (n < 0) break;
            out.write(buf, 0, n);
            left -= n;
        }
        return out.toByteArray();
    }

    private static String formField(byte[] body, String name) {
        String s = new String(body, 0, body.length);
        String[] pairs = s.split("&");
        for (int i = 0; i < pairs.length; i++) {
            int eq = pairs[i].indexOf('=');
            String k = eq >= 0 ? pairs[i].substring(0, eq) : pairs[i];
            if (k.equals(name)) {
                String v = eq >= 0 ? pairs[i].substring(eq + 1) : "";
                return urlDecode(v);
            }
        }
        return null;
    }

    private static String urlDecode(String s) {
        byte[] src = s.getBytes();
        ByteArrayOutputStream out = new ByteArrayOutputStream(src.length);
        for (int i = 0; i < src.length; i++) {
            int c = src[i] & 0xff;
            if (c == '+') out.write(' ');
            else if (c == '%' && i + 2 < src.length) {
                int h = Character.digit((char) src[i + 1], 16);
                int l = Character.digit((char) src[i + 2], 16);
                if (h >= 0 && l >= 0) {
                    out.write((h << 4) | l);
                    i += 2;
                } else out.write(c);
            } else out.write(c);
        }
        try { return new String(out.toByteArray(), "UTF-8"); } catch (Exception e) { return new String(out.toByteArray()); }
    }

    private static void respond(Socket s, int code, String html) throws IOException {
        String status = code == 200 ? "OK" : code == 404 ? "Not Found" : code == 405 ? "Method Not Allowed" : code == 413 ? "Payload Too Large" : "Bad Request";
        byte[] bytes = html.getBytes("UTF-8");
        StringBuilder h = new StringBuilder();
        h.append("HTTP/1.1 ").append(code).append(' ').append(status).append("\r\n");
        h.append("Content-Type: text/html; charset=utf-8\r\n");
        h.append("Content-Length: ").append(bytes.length).append("\r\n");
        h.append("Cache-Control: no-store\r\n");
        h.append("X-Content-Type-Options: nosniff\r\n");
        h.append("Connection: close\r\n\r\n");
        OutputStream out = s.getOutputStream();
        out.write(h.toString().getBytes("UTF-8"));
        out.write(bytes);
        out.flush();
    }

    private static String lanIp() {
        String other = null;
        try {
            Enumeration<NetworkInterface> ifs = NetworkInterface.getNetworkInterfaces();
            while (ifs != null && ifs.hasMoreElements()) {
                NetworkInterface ni = ifs.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                String name = ni.getName() == null ? "" : ni.getName().toLowerCase(Locale.US);
                if (name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("pdp") || name.startsWith("dummy") || name.startsWith("tun") || name.startsWith("ppp") || name.startsWith("sit") || name.startsWith("ip6tnl")) continue;
                boolean pref = name.startsWith("wlan") || name.startsWith("eth") || name.startsWith("en") || name.startsWith("ap");
                Enumeration<InetAddress> as = ni.getInetAddresses();
                while (as.hasMoreElements()) {
                    InetAddress a = as.nextElement();
                    if (!(a instanceof Inet4Address) || a.isLoopbackAddress()) continue;
                    if (!a.isSiteLocalAddress()) continue;
                    if (pref) return a.getHostAddress();
                    if (other == null) other = a.getHostAddress();
                }
            }
        } catch (Exception ignored) {}
        return other;
    }

    private static final String CSS =
        "body{margin:0;background:#070709;color:#F5F5F5;font:16px/1.45 -apple-system,'Segoe UI',Roboto,Ubuntu,sans-serif}" +
        ".w{max-width:520px;margin:0 auto;padding:28px 20px 40px}" +
        ".lg{font:800 30px/1 sans-serif;letter-spacing:.02em;color:#fff;margin:8px 0 26px}.lg b{color:#E50914}" +
        "h1{font-size:26px;line-height:1.15;margin:0 0 12px}p{margin:0 0 16px;color:#B9B9C2}" +
        "label{display:block;font-weight:700;margin:0 0 8px;color:#fff}" +
        "textarea{display:block;width:100%;box-sizing:border-box;min-height:110px;padding:14px;border-radius:14px;border:2px solid #2A2A30;background:#141417;color:#fff;font:16px/1.4 monospace;outline:none}" +
        "textarea:focus{border-color:#E50914}" +
        "input{display:block;width:100%;box-sizing:border-box;padding:14px;border-radius:14px;border:2px solid #2A2A30;background:#141417;color:#fff;font:16px/1.4 sans-serif;outline:none}" +
        "input:focus{border-color:#E50914}" +
        ".xf label{margin-top:14px}" +
        ".or{display:flex;align-items:center;gap:12px;margin:28px 0 4px;color:#8A8A93;font-size:14px}.or i{flex:1;height:1px;background:#2A2A30}" +
        "button{display:block;width:100%;margin-top:16px;padding:16px;border:0;border-radius:14px;background:#E50914;color:#fff;font:700 18px sans-serif}" +
        "button:active{background:#B00710}" +
        ".err{background:#2A1113;border:1px solid #E50914;color:#FFB3B8;border-radius:12px;padding:12px 14px;margin:0 0 18px}" +
        ".ok{background:#0F2A1A;border:1px solid #22C55E;color:#BBF7D0;border-radius:12px;padding:14px;margin:0 0 18px}" +
        ".hint{font-size:14px;color:#8A8A93;margin-top:22px}code{color:#E5E5EA;word-break:break-all}";

    private static String pageShell(String title, String body) {
        return "<!DOCTYPE html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>" + title + "</title><style>" + CSS + "</style></head><body><div class=\"w\"><div class=\"lg\">NT<b>Max</b></div>" + body + "</div></body></html>";
    }

    private static String pageForm(String token, String error) {
        String err = error.length() > 0 ? "<div class=\"err\">" + error + "</div>" : "";
        String body = "<h1>Enviar lista para a TV</h1>" +
            "<p>Cole o link da sua lista M3U e toque em <b>Enviar para a TV</b>. A TV carrega a lista e abre o app na hora.</p>" + err +
            "<form method=\"post\" action=\"/" + token + "\" accept-charset=\"utf-8\">" +
            "<label for=\"link\">Link da lista M3U</label>" +
            "<textarea id=\"link\" name=\"link\" autocapitalize=\"off\" autocorrect=\"off\" spellcheck=\"false\" placeholder=\"http://servidor.com/lista.m3u\"></textarea>" +
            "<button type=\"submit\">Enviar para a TV</button></form>" +
            "<p class=\"hint\">No app da sua lista, copie o endereco M3U e cole aqui. O celular e a TV precisam estar no mesmo Wi-Fi.</p>" +
            "<div class=\"or\"><i></i><span>ou use o Xtream</span><i></i></div>" +
            "<form method=\"post\" action=\"/" + token + "\" accept-charset=\"utf-8\" class=\"xf\">" +
            "<label for=\"server\">Servidor Xtream</label>" +
            "<input id=\"server\" name=\"server\" autocapitalize=\"off\" autocorrect=\"off\" spellcheck=\"false\" placeholder=\"http://servidor.com:8080\">" +
            "<label for=\"user\">Usuario Xtream</label>" +
            "<input id=\"user\" name=\"user\" autocapitalize=\"off\" autocorrect=\"off\" spellcheck=\"false\" placeholder=\"usuario\">" +
            "<label for=\"pass\">Senha Xtream</label>" +
            "<input id=\"pass\" name=\"pass\" type=\"password\" autocapitalize=\"off\" autocorrect=\"off\" spellcheck=\"false\" placeholder=\"senha\">" +
            "<button type=\"submit\">Enviar para a TV</button></form>" +
            "<p class=\"hint\">No Xtream, use o endereco do servidor (com http:// e a porta, se houver), o usuario e a senha da sua lista.</p>";
        return pageShell("NTMax - Enviar lista", body);
    }

    private static String pageOk() {
        String body = "<h1>Link enviado!</h1>" +
            "<div class=\"ok\">A TV recebeu o link e esta carregando a lista. Pode fechar esta pagina.</div>" +
            "<p>Se a TV mostrar algum erro, volte e envie o link de novo.</p>";
        return pageShell("NTMax - Enviado", body);
    }

    private static String pageMsg(String title, String msg) {
        String body = "<h1>" + title + "</h1><p>" + msg + "</p>";
        return pageShell("NTMax", body);
    }
}

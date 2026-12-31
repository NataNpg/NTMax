package br.com.comboflix.tv;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.JsonReader;
import android.util.JsonToken;
import android.util.Log;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONObject;

import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.Charset;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

// Download e leitura de listas em segundo plano, sem carregar o texto inteiro na memoria do WebView.
// M3U: baixa em streaming, classifica cada linha (mesmas regras do ntmax.js) e grava
// channels.jsonl / movies.jsonl / series.jsonl (um array JSON curto por linha) + meta.json.
// Xtream: conversa com o player_api.php e grava os mesmos arquivos.
// O JS le os arquivos em pedacos por readChunk() e recebe o andamento por __ntIngestProg/__ntIngestDone.
public class NtIngestBridge {
    private static final String TAG = "NTMax";
    private static final Charset UTF8 = StandardCharsets.UTF_8;

    private static final String MSG_EMPTY = "O link respondeu vazio. Confira o endereco da lista.";
    private static final String MSG_HTML = "O link abriu uma pagina, nao uma lista M3U.";
    private static final String MSG_HLS_CH = "Esse link e de um canal (.m3u8), nao de uma lista M3U.";
    private static final String MSG_NOEXTM3U = "O link nao retornou uma lista M3U (nao encontrei #EXTM3U).";
    private static final String MSG_HLS_LIST = "Esse link e de um canal (.m3u8), nao uma lista M3U de canais.";
    private static final String MSG_CONTENT = "O conteudo nao parece uma lista M3U (precisa comecar com #EXTM3U e ter canais).";
    private static final String MSG_HTTP = "O servidor respondeu HTTP ";
    private static final String MSG_NET = "Falha de rede: nao consegui acessar o link. Verifique a internet e o endereco.";
    private static final String MSG_TIMEOUT = "Tempo esgotado (180s) ao buscar a lista no link. O servidor demorou muito para responder; tente de novo.";
    private static final String MSG_XT_TIMEOUT = "O servidor Xtream demorou para responder. Tente de novo.";
    private static final String MSG_XT_NET = "Nao consegui conectar ao servidor Xtream. Verifique a internet e o endereco.";
    private static final String MSG_XT_HTTP = "O servidor Xtream respondeu com erro ";
    private static final String MSG_XT_BADLOGIN = "Usuario ou senha Xtream incorretos. Confira e tente de novo.";
    private static final String MSG_XT_INACTIVE = "Sua conta Xtream nao esta ativa (expirada, bloqueada ou desativada).";
    private static final String MSG_XT_NOT = "O servidor nao respondeu como Xtream. Confira o endereco, usuario e senha.";
    private static final String MSG_XT_EMPTY = "Nenhum canal, filme ou serie encontrado nessa conta Xtream. Confira usuario, senha e servidor.";

    private static final int AUTH_OK = 1, AUTH_BAD = 2, AUTH_INACTIVE = 3, AUTH_NOT = 4, AUTH_EMPTY = 5;

    // Estado compartilhado entre instancias: quando a Activity e recriada (AndroidApp.reload),
    // a WebView nova ganha uma ponte nova que precisa "grudar" no job que ja esta rodando.
    private static final Object lock = new Object();
    private static Job current;
    private static int seq = 0;
    private static volatile WebView target;
    private static volatile Context appCtx;
    private static NtIngestBridge lastDoneOwner;
    private static long lastDoneAt = 0;
    private static String lastDoneKind = "", lastDoneId = "", lastDoneA = "", lastDoneB = "", lastDoneC = "";
    private static JSONObject lastDoneEv;

    private final WebView web;

    public NtIngestBridge(WebView web) {
        this.web = web;
        if (web != null) {
            target = web;
            Context c = web.getContext();
            if (c != null) appCtx = c.getApplicationContext();
        }
    }

    private static final class Job {
        final int id;
        final String kind, listId, a, b, c;
        volatile boolean cancelled;
        volatile HttpURLConnection conn;
        Thread thread;
        long bytesTotal;
        Job(int id, String kind, String listId, String a, String b, String c) {
            this.id = id; this.kind = kind; this.listId = listId; this.a = a; this.b = b; this.c = c;
        }
    }

    private static final class DoneInfo {
        int channels, movies, series, items;
        long bytes, ms;
    }

    private static final class JobFail extends Exception {
        JobFail(String m) { super(m); }
    }

    private static final class Cancelled extends Exception {
        Cancelled() { super("cancelled"); }
    }

    private static final class Cat {
        String g;
        int i;
    }

    private static final class Epi {
        String json;
        int season, number;
    }

    private static final class SeriesAgg {
        String id, title, genre, poster = "";
        int year;
        final ArrayList<long[]> eps = new ArrayList<long[]>();
        final HashSet<String> ids = new HashSet<String>();
    }

    private static class StreamItem {
        void onItem(int n, Map<String, String> f) throws Exception {}
    }

    // ================= ponte JS =================

    @JavascriptInterface
    public String start(String kind, String listId, String a, String b, String c) {
        JSONObject out = new JSONObject();
        try {
            if (web == null || web.getContext() == null) { out.put("ok", false); out.put("error", "sem_contexto"); return out.toString(); }
            target = web;
            appCtx = web.getContext().getApplicationContext();
            if (!isSafeId(listId)) { out.put("ok", false); out.put("error", "id"); return out.toString(); }
            if (!"m3u".equals(kind) && !"xtream".equals(kind)) { out.put("ok", false); out.put("error", "kind"); return out.toString(); }
            String aa = a == null ? "" : a.trim();
            String bb = b == null ? "" : b;
            String cc = c == null ? "" : c;
            String low = aa.toLowerCase(Locale.ROOT);
            if (!(low.startsWith("http://") || low.startsWith("https://"))) { out.put("ok", false); out.put("error", "url"); return out.toString(); }
            if ("xtream".equals(kind) && (bb.length() == 0 || cc.length() == 0)) { out.put("ok", false); out.put("error", "xtream"); return out.toString(); }
            Job job = null;
            Job prev = null;
            JSONObject replay = null;
            synchronized (lock) {
                Job run = current;
                boolean sameXt = "m3u".equals(kind) || (run != null && run.b.equals(bb) && run.c.equals(cc));
                if (run != null && !run.cancelled && run.kind.equals(kind) && run.listId.equals(listId) && run.a.equals(aa) && sameXt) {
                    out.put("ok", true);
                    out.put("job", run.id);
                    out.put("attached", true);
                    Log.i(TAG, "[NTMax] ingest attach kind=" + kind + " id=" + listId + " job=" + run.id);
                    return out.toString();
                }
                if (run == null && lastDoneEv != null && lastDoneOwner != this
                        && System.currentTimeMillis() - lastDoneAt < 300000
                        && kind.equals(lastDoneKind) && listId.equals(lastDoneId) && aa.equals(lastDoneA)
                        && ("m3u".equals(kind) || (bb.equals(lastDoneB) && cc.equals(lastDoneC)))) {
                    replay = lastDoneEv;
                    lastDoneEv = null;
                    final int rj = replay.optInt("job");
                    out.put("ok", true);
                    out.put("job", rj);
                    out.put("attached", true);
                    Log.i(TAG, "[NTMax] ingest attach kind=" + kind + " id=" + listId + " job=" + rj + " done-replay");
                } else {
                    prev = current;
                    current = null;
                    seq++;
                    job = new Job(seq, kind, listId, aa, bb, cc);
                    current = job;
                    lastDoneEv = null;
                }
            }
            if (replay != null) { sendEvent("window.__ntIngestDone", replay); return out.toString(); }
            if (job == null) { out.put("ok", false); out.put("error", "falha"); return out.toString(); }
            final Job jb = job;
            if (prev != null) { prev.cancelled = true; disconnect(prev); }
            Thread t = new Thread(new Runnable() {
                public void run() { runJob(jb); }
            }, "NtIngest");
            t.setDaemon(true);
            jb.thread = t;
            t.start();
            out.put("ok", true);
            out.put("job", jb.id);
            Log.i(TAG, "[NTMax] ingest start kind=" + kind + " id=" + listId + " job=" + jb.id + " host=" + hostOf(aa));
            return out.toString();
        } catch (Exception e) {
            Log.i(TAG, "[NTMax] ingest start err " + e.getClass().getSimpleName());
            try { out.put("ok", false); out.put("error", "falha"); } catch (Exception ignored) {}
            return out.toString();
        }
    }

    @JavascriptInterface
    public void cancel() {
        Job j;
        synchronized (lock) { j = current; current = null; }
        if (j != null) { j.cancelled = true; disconnect(j); }
    }

    @JavascriptInterface
    public String readChunk(String listId, String kind, long byteOffset, int maxBytes) {
        try {
            if (!isSafeId(listId)) return "{\"missing\":true,\"next\":-1,\"data\":\"\"}";
            if (!"channels".equals(kind) && !"movies".equals(kind) && !"series".equals(kind)) return "{\"missing\":true,\"next\":-1,\"data\":\"\"}";
            File f = new File(listDir(listId), kind + ".jsonl");
            if (!f.isFile()) return "{\"missing\":true,\"next\":-1,\"data\":\"\"}";
            int want = maxBytes <= 0 ? 262144 : Math.max(4096, Math.min(maxBytes, 524288));
            RandomAccessFile raf = new RandomAccessFile(f, "r");
            try {
                long len = raf.length();
                if (byteOffset < 0) byteOffset = 0;
                if (byteOffset >= len) return "{\"next\":-1,\"data\":\"\"}";
                int toRead = (int) Math.min((long) want, len - byteOffset);
                byte[] buf = new byte[toRead];
                raf.seek(byteOffset);
                int n = 0;
                while (n < toRead) {
                    int r = raf.read(buf, n, toRead - n);
                    if (r < 0) break;
                    n += r;
                }
                if (n == 0) return "{\"next\":-1,\"data\":\"\"}";
                boolean eof = byteOffset + n >= len;
                int cut = n;
                if (!eof) {
                    int i = n - 1, cont = 0;
                    while (i >= 0 && cont < 3 && (buf[i] & 0xC0) == 0x80) { i--; cont++; }
                    if (i >= 0) {
                        int b0 = buf[i] & 0xFF;
                        int need = b0 < 0x80 ? 1 : (b0 >> 5) == 0x6 ? 2 : (b0 >> 4) == 0xE ? 3 : (b0 >> 3) == 0x1E ? 4 : 1;
                        if (n - i < need) cut = i;
                    }
                }
                String data = new String(buf, 0, cut, UTF8);
                long next = eof ? -1 : byteOffset + cut;
                return "{\"next\":" + next + ",\"data\":" + jsQuote(data) + "}";
            } finally {
                try { raf.close(); } catch (Exception ignored) {}
            }
        } catch (Exception e) {
            return "{\"missing\":true,\"next\":-1,\"data\":\"\"}";
        }
    }

    @JavascriptInterface
    public String has(String listId) {
        try {
            if (!isSafeId(listId)) return "0";
            File d = listDir(listId);
            boolean ok = new File(d, "meta.json").isFile() && new File(d, "channels.jsonl").isFile()
                && new File(d, "movies.jsonl").isFile() && new File(d, "series.jsonl").isFile();
            return ok ? "1" : "0";
        } catch (Exception e) {
            return "0";
        }
    }

    @JavascriptInterface
    public void remove(String listId) {
        try {
            if (isSafeId(listId)) deleteTree(listDir(listId));
        } catch (Exception ignored) {}
    }

    // ================= execucao do job =================

    private void runJob(final Job job) {
        long t0 = System.currentTimeMillis();
        DoneInfo info = null;
        String err = null;
        try {
            File dir = listDir(job.listId);
            if (!dir.exists() && !dir.mkdirs()) throw new JobFail("Nao consegui salvar a lista no aparelho.");
            if ("m3u".equals(job.kind)) info = runM3u(job, dir, t0);
            else info = runXtream(job, dir, t0);
        } catch (Cancelled ce) {
            return;
        } catch (JobFail jf) {
            err = jf.getMessage();
        } catch (SocketTimeoutException te) {
            err = "m3u".equals(job.kind) ? MSG_TIMEOUT : MSG_XT_TIMEOUT;
        } catch (Exception e) {
            Log.i(TAG, "[NTMax] ingest err kind=" + job.kind + " id=" + job.listId + " ex=" + e.getClass().getSimpleName() + " host=" + hostOf(job.a));
            err = netError(job, e);
        }
        if (job.cancelled) return;
        synchronized (lock) { if (current == job) current = null; }
        JSONObject ev = new JSONObject();
        if (err != null) {
            Log.i(TAG, "[NTMax] ingest fail kind=" + job.kind + " id=" + job.listId + " msg=" + err);
            try {
                ev.put("job", job.id);
                ev.put("ok", false);
                ev.put("cancelled", false);
                ev.put("msg", err);
            } catch (Exception ignored) {}
            sendEvent("window.__ntIngestDone", ev);
            return;
        }
        Log.i(TAG, "[NTMax] ingest done kind=" + job.kind + " id=" + job.listId + " items=" + info.items
            + " channels=" + info.channels + " movies=" + info.movies + " series=" + info.series
            + " bytes=" + info.bytes + " ms=" + info.ms);
        try {
            ev.put("job", job.id);
            ev.put("ok", true);
            ev.put("cancelled", false);
            ev.put("kind", job.kind);
            ev.put("listId", job.listId);
            JSONObject c = new JSONObject();
            c.put("channels", info.channels);
            c.put("movies", info.movies);
            c.put("series", info.series);
            ev.put("counts", c);
            ev.put("items", info.items);
            ev.put("bytes", info.bytes);
            ev.put("ms", info.ms);
            ev.put("status", 200);
        } catch (Exception ignored) {}
        synchronized (lock) {
            lastDoneOwner = this;
            lastDoneAt = System.currentTimeMillis();
            lastDoneKind = job.kind; lastDoneId = job.listId; lastDoneA = job.a; lastDoneB = job.b; lastDoneC = job.c;
            lastDoneEv = ev;
        }
        sendEvent("window.__ntIngestDone", ev);
    }

    private static String netError(Job job, Exception e) {
        boolean xt = !"m3u".equals(job.kind);
        String host = hostOf(job.a);
        String at = host.length() > 0 ? " (" + host + ")" : "";
        if (e instanceof java.net.UnknownHostException) {
            return xt
                ? "Nao achei o servidor Xtream" + at + ". Confira o endereco (ex.: http://servidor.com:8080) e se a TV esta com internet."
                : "Nao achei o servidor da lista" + at + ". Confira o link e se a TV esta com internet.";
        }
        if (e instanceof java.net.ConnectException) {
            return xt
                ? "O servidor Xtream" + at + " recusou a conexao. Confira o endereco e a porta."
                : "O servidor da lista" + at + " recusou a conexao. Confira o link.";
        }
        if (isTlsErr(e)) {
            return xt
                ? "O servidor Xtream" + at + " nao aceitou a conexao segura. Confira se o endereco esta certo (http:// ou https://)."
                : "O servidor da lista" + at + " nao aceitou a conexao segura. Confira se o link esta certo (http:// ou https://).";
        }
        return xt ? MSG_XT_NET : MSG_NET;
    }

    // ================= M3U =================

    private DoneInfo runM3u(Job job, File dir, long t0) throws Exception {
        String url = job.a;
        HttpURLConnection conn = openGet(job, url, 20000, 60000);
        try {
            int st = conn.getResponseCode();
            if (st < 200 || st >= 300) throw new JobFail(MSG_HTTP + st + " ao buscar a lista.");
            long total = -1;
            String cl = conn.getHeaderField("Content-Length");
            if (cl != null) {
                try {
                    long v = Long.parseLong(cl.trim());
                    if (v > 0) total = v;
                } catch (Exception ignored) {}
            }
            Charset cs = charsetOf(conn.getContentType());
            Counter counter = new Counter(job, conn, total, 1, null);
            BufferedReader br = new BufferedReader(new InputStreamReader(counter, cs), 65536);
            File fCh = new File(dir, "channels.tmp" + job.id);
            File fMv = new File(dir, "movies.tmp" + job.id);
            File fSr = new File(dir, "series.tmp" + job.id);
            File fEp = new File(dir, "episodes.tmp" + job.id);
            JsonlWriter chW = null, mvW = null, srW = null;
            PosOutputStream epOut = null;
            boolean committed = false;
            try {
                chW = new JsonlWriter(fCh);
                mvW = new JsonlWriter(fMv);
                epOut = new PosOutputStream(new BufferedOutputStream(new FileOutputStream(fEp), 65536));

                StringBuilder head = new StringBuilder(640);
                boolean leading = true, headChecked = false;
                boolean hasExtm3u = false, hasExtinfColon = false, hasHlsTag = false, hasTvgAttr = false;
                boolean hasPending = false;
                String pendingName = "", pendingLogo = "", pendingGroup = "";
                String extgrp = "";
                int entries = 0, chCount = 0, mvCount = 0, srCount = 0;
                HashMap<String, Integer> groupIndex = new HashMap<String, Integer>();
                HashMap<String, Integer> groupFlags = new HashMap<String, Integer>();
                LinkedHashMap<String, SeriesAgg> seriesMap = new LinkedHashMap<String, SeriesAgg>();
                String[] attrBuf = new String[3];
                long lastReadPost = System.currentTimeMillis();

                String rawLine;
                while ((rawLine = br.readLine()) != null) {
                    if (job.cancelled) throw new Cancelled();
                    if (!headChecked) {
                        if (leading) {
                            String s = stripLeadingWs(rawLine);
                            if (s.length() > 0) { leading = false; appendHead(head, s); }
                        } else {
                            if (head.length() > 0) appendHead(head, "\n");
                            appendHead(head, rawLine);
                        }
                        if (head.length() >= 600) {
                            headChecked = true;
                            String fail = headError(head.substring(0, 600).toLowerCase(Locale.ROOT));
                            if (fail != null) throw new JobFail(fail);
                        }
                    }
                    String line = jsTrim(rawLine);
                    if (line.length() == 0) continue;
                    if (line.charAt(0) == '#') {
                        if (!hasExtinfColon && containsCI(line, "#extinf:")) hasExtinfColon = true;
                        if (!hasExtm3u && containsCI(line, "#extm3u")) hasExtm3u = true;
                        if (!hasHlsTag && (containsCI(line, "#ext-x-targetduration") || containsCI(line, "#ext-x-stream-inf")
                            || containsCI(line, "#ext-x-media-sequence") || containsCI(line, "#ext-x-playlist-type"))) hasHlsTag = true;
                        if (!hasTvgAttr && (containsCI(line, "group-title=") || containsCI(line, "tvg-logo=")
                            || containsCI(line, "tvg-id=") || containsCI(line, "tvg-name="))) hasTvgAttr = true;

                        if (startsWithCI(line, "#EXTINF")) {
                            int colon = line.indexOf(':');
                            String body = line.substring(colon + 1);
                            int comma = body.lastIndexOf(',');
                            String hd = comma >= 0 ? body.substring(0, comma) : body;
                            String title = comma >= 0 ? jsTrim(body.substring(comma + 1)) : "";
                            attrBuf[0] = null; attrBuf[1] = null; attrBuf[2] = null;
                            scanExtInfAttrs(hd, attrBuf);
                            hasPending = true;
                            pendingName = title.length() > 0 ? title : (attrBuf[0] != null ? attrBuf[0] : "");
                            pendingLogo = attrBuf[1] != null ? attrBuf[1] : "";
                            pendingGroup = attrBuf[2] != null ? attrBuf[2] : "";
                            continue;
                        }
                        if (startsWithCI(line, "#EXTGRP:")) {
                            int colon = line.indexOf(':');
                            extgrp = jsTrim(line.substring(colon + 1));
                            continue;
                        }
                        continue;
                    }

                    String uurl = line;
                    String nm = hasPending ? jsTrim(pendingName) : "";
                    if (nm.length() == 0) {
                        String dec = jsDecodeURIComponent(lastSegment(uurl));
                        if (dec != null && dec.length() > 0) nm = dec;
                        if (nm.length() == 0) nm = uurl;
                    }
                    String rawGrp = hasPending && pendingGroup.length() > 0 ? pendingGroup : (extgrp.length() > 0 ? extgrp : "Sem grupo");
                    String grp = jsTrim(rawGrp);
                    if (grp.length() == 0) grp = "Sem grupo";
                    String logo = safeLogo(hasPending ? pendingLogo : "");
                    hasPending = false; pendingName = ""; pendingLogo = ""; pendingGroup = "";

                    entries++;
                    String name = jsTrim(nm);
                    if (name.length() == 0 || uurl.length() == 0) continue;
                    String group = jsTrim(grp);
                    if (group.length() == 0) group = "Outros";
                    Integer gidx = groupIndex.get(group);
                    if (gidx == null) { gidx = groupIndex.size(); groupIndex.put(group, gidx); }

                    Integer gf = groupFlags.get(group);
                    if (gf == null) {
                        int f = 0;
                        if (P_GRP_SERIES.matcher(group).find()) f |= 1;
                        if (P_GRP_MOVIE.matcher(group).find()) f |= 2;
                        gf = Integer.valueOf(f);
                        groupFlags.put(group, gf);
                    }
                    boolean grpSeries = (gf.intValue() & 1) != 0;
                    boolean grpMovie = (gf.intValue() & 2) != 0;
                    boolean urlSeries = urlIsSeries(uurl);
                    boolean urlMovie = urlIsMovie(uurl);
                    boolean urlLive = urlIsLive(uurl);
                    boolean fileMovie = urlIsFileMovie(uurl);
                    int[] ep = mayHaveEpisode(name) ? matchEpisode(name) : null;
                    boolean isSeries = urlSeries || grpSeries || (ep != null && !urlLive);

                    if (isSeries) {
                        String seriesTitle, epTitle;
                        int season, number;
                        if (ep != null) {
                            String before = name.substring(0, ep[2]);
                            seriesTitle = cleanTitle(before);
                            if (seriesTitle.length() == 0) seriesTitle = cleanTitle(name.substring(0, ep[2]) + " " + name.substring(ep[2] + ep[3]));
                            if (seriesTitle.length() == 0) seriesTitle = jsTrim(before);
                            if (seriesTitle.length() == 0) seriesTitle = group;
                            season = ep[0];
                            number = ep[1];
                            epTitle = cleanTitle(name.substring(ep[2] + ep[3]));
                        } else {
                            seriesTitle = cleanTitle(name);
                            if (seriesTitle.length() == 0) seriesTitle = name;
                            season = 1;
                            number = 1;
                            epTitle = "";
                        }
                        String key = norm(seriesTitle);
                        int y = yearOf(name);
                        SeriesAgg se = seriesMap.get(key);
                        if (se == null) {
                            srCount++;
                            se = new SeriesAgg();
                            se.id = "s" + srCount;
                            se.title = seriesTitle;
                            se.year = y;
                            se.genre = group;
                            se.poster = logo;
                            seriesMap.put(key, se);
                        }
                        if (se.poster.length() == 0 && logo.length() > 0) se.poster = logo;
                        if (se.year == 0) se.year = y;
                        String baseId = se.id + "e" + season + "-" + number;
                        String eid = baseId;
                        int dup = 2;
                        while (se.ids.contains(eid)) { dup++; eid = baseId + "-" + dup; }
                        se.ids.add(eid);
                        StringBuilder sb = new StringBuilder(220);
                        sb.append("{\"id\":"); jstr(sb, eid);
                        sb.append(",\"title\":"); jstr(sb, epTitle);
                        sb.append(",\"season\":").append(season);
                        sb.append(",\"number\":").append(number);
                        sb.append(",\"duration\":0,\"stream\":"); jstr(sb, uurl);
                        sb.append(",\"seriesId\":"); jstr(sb, se.id);
                        sb.append(",\"poster\":"); jstr(sb, logo);
                        sb.append("}");
                        byte[] eb = sb.toString().getBytes(UTF8);
                        long off = epOut.pos;
                        epOut.write(eb, 0, eb.length);
                        epOut.write('\n');
                        se.eps.add(new long[]{off, eb.length, season, number});
                    } else if (urlMovie || fileMovie || (grpMovie && !urlLive)) {
                        mvCount++;
                        String mt = cleanTitle(name);
                        if (mt.length() == 0) mt = name;
                        StringBuilder sb = new StringBuilder(240);
                        sb.append("{\"id\":\"m").append(mvCount).append("\"");
                        sb.append(",\"type\":\"movie\",\"title\":"); jstr(sb, mt);
                        sb.append(",\"year\":").append(yearOf(name));
                        sb.append(",\"duration\":0,\"genre\":"); jstr(sb, group);
                        sb.append(",\"rating\":\"\",\"stream\":"); jstr(sb, uurl);
                        sb.append(",\"plot\":\"\",\"poster\":"); jstr(sb, logo);
                        sb.append("}");
                        mvW.add(sb.toString());
                    } else {
                        chCount++;
                        StringBuilder sb = new StringBuilder(240);
                        sb.append("{\"id\":\"c").append(chCount).append("\"");
                        sb.append(",\"type\":\"live\",\"number\":").append(chCount);
                        sb.append(",\"name\":"); jstr(sb, name);
                        sb.append(",\"stream\":"); jstr(sb, uurl);
                        sb.append(",\"genre\":"); jstr(sb, group);
                        sb.append(",\"poster\":"); jstr(sb, logo);
                        sb.append(",\"gi\":").append(gidx.intValue());
                        sb.append("}");
                        chW.add(sb.toString());
                    }
                    if ((entries & 1023) == 0) {
                        long nowPost = System.currentTimeMillis();
                        if (nowPost - lastReadPost >= 400) {
                            lastReadPost = nowPost;
                            postProg(job, "read", "Lendo a lista… " + entries + " itens", counter.count, total);
                        }
                    }
                }

                if (!headChecked) {
                    if (head.length() == 0) throw new JobFail(MSG_EMPTY);
                    String fail = headError(head.toString().toLowerCase(Locale.ROOT));
                    if (fail != null) throw new JobFail(fail);
                }
                chW.flush();
                mvW.flush();
                epOut.close();
                epOut = null;
                try { br.close(); } catch (Exception ignored) {}

                if (!(hasExtm3u || hasExtinfColon)) throw new JobFail(MSG_CONTENT);
                if (hasHlsTag && !hasTvgAttr) throw new JobFail(MSG_HLS_LIST);
                if (entries == 0) throw new JobFail(MSG_CONTENT);

                postProg(job, "read", "Lendo a lista… " + entries + " itens", counter.count, total);
                Log.i(TAG, "[NTMax] ingest read kind=m3u id=" + job.listId + " items=" + entries + " bytes=" + counter.count + " ms=" + (System.currentTimeMillis() - t0));

                long tFin = System.currentTimeMillis();
                srW = new JsonlWriter(fSr);
                finalizeSeries(job, seriesMap, fEp, srW);
                srW.close();
                srW = null;
                Log.i(TAG, "[NTMax] ingest finalize kind=m3u id=" + job.listId + " series=" + srCount + " ms=" + (System.currentTimeMillis() - tFin));

                DoneInfo info = new DoneInfo();
                info.channels = chCount;
                info.movies = mvCount;
                info.series = srCount;
                info.items = entries;
                info.bytes = counter.count;
                info.ms = System.currentTimeMillis() - t0;
                String meta = "{\"v\":1,\"kind\":\"m3u\",\"counts\":{\"channels\":" + chCount + ",\"movies\":" + mvCount + ",\"series\":" + srCount
                    + "},\"items\":" + entries + ",\"bytes\":" + counter.count + ",\"updatedAt\":" + System.currentTimeMillis() + "}";
                commit(job, dir, new File[]{fCh, fMv, fSr}, new String[]{"channels.jsonl", "movies.jsonl", "series.jsonl"}, meta);
                committed = true;
                return info;
            } finally {
                try { if (chW != null) chW.abort(); } catch (Exception ignored) {}
                try { if (mvW != null) mvW.abort(); } catch (Exception ignored) {}
                try { if (srW != null) srW.abort(); } catch (Exception ignored) {}
                try { if (epOut != null) epOut.close(); } catch (Exception ignored) {}
                try { br.close(); } catch (Exception ignored) {}
                fEp.delete();
                if (!committed) { fCh.delete(); fMv.delete(); fSr.delete(); }
            }
        } finally {
            try { conn.disconnect(); } catch (Exception ignored) {}
        }
    }

    private void finalizeSeries(Job job, LinkedHashMap<String, SeriesAgg> seriesMap, File fEp, JsonlWriter srW) throws Exception {
        RandomAccessFile raf = new RandomAccessFile(fEp, "r");
        try {
            int doneSr = 0, totalSr = seriesMap.size();
            for (SeriesAgg se : seriesMap.values()) {
                if (job.cancelled) throw new Cancelled();
                doneSr++;
                if (doneSr % 200 == 0) postProg(job, "read", "Organizando " + doneSr + " de " + totalSr + " series…", 0, -1);
                List<Epi> list = new ArrayList<Epi>(se.eps.size());
                for (long[] p : se.eps) {
                    byte[] b = new byte[(int) p[1]];
                    raf.seek(p[0]);
                    raf.readFully(b);
                    Epi e = new Epi();
                    e.json = new String(b, UTF8);
                    e.season = (int) p[2];
                    e.number = (int) p[3];
                    list.add(e);
                }
                Collections.sort(list, new Comparator<Epi>() {
                    public int compare(Epi a, Epi b) {
                        if (a.season != b.season) return a.season < b.season ? -1 : 1;
                        if (a.number != b.number) return a.number < b.number ? -1 : 1;
                        return 0;
                    }
                });
                HashSet<Integer> seasons = new HashSet<Integer>();
                for (Epi e : list) seasons.add(Integer.valueOf(e.season));
                int seasonCount = seasons.size() > 0 ? seasons.size() : 1;
                StringBuilder sb = new StringBuilder(600 + list.size() * 180);
                sb.append("{\"id\":"); jstr(sb, se.id);
                sb.append(",\"type\":\"series\",\"title\":"); jstr(sb, se.title);
                sb.append(",\"year\":").append(se.year);
                sb.append(",\"genre\":"); jstr(sb, se.genre);
                sb.append(",\"rating\":\"\",\"seasons\":").append(seasonCount);
                sb.append(",\"plot\":\"\",\"poster\":"); jstr(sb, se.poster);
                sb.append(",\"episodes\":[");
                for (int k = 0; k < list.size(); k++) {
                    if (k > 0) sb.append(',');
                    sb.append(list.get(k).json);
                }
                sb.append("]}");
                srW.add(sb.toString());
            }
        } finally {
            try { raf.close(); } catch (Exception ignored) {}
        }
    }

    // ================= Xtream =================

    private DoneInfo runXtream(Job job, File dir, long t0) throws Exception {
        final String base = jsTrim(job.a == null ? "" : job.a).replaceAll("/+$", "");
        final String user = job.b == null ? "" : job.b;
        final String pass = job.c == null ? "" : job.c;
        String encU = encComp(user);
        String encP = encComp(pass);
        String api = base + "/player_api.php?username=" + encU + "&password=" + encP;
        final String Q = api + "&action=";
        postProg(job, "phase", "Conectando ao Xtream…", 0, -1);
        int auth = xtreamAuth(job, api);
        if (auth == AUTH_INACTIVE) throw new JobFail(MSG_XT_INACTIVE);
        if (auth == AUTH_BAD || auth == AUTH_EMPTY) throw new JobFail(MSG_XT_BADLOGIN);
        if (auth != AUTH_OK) throw new JobFail(MSG_XT_NOT);

        postProg(job, "phase", "Buscando canais…", 0, -1);
        final Map<String, Cat> liveCats = readCategories(job, Q + "get_live_categories", "Buscando canais…");
        File fCh = new File(dir, "channels.tmp" + job.id);
        File fMv = new File(dir, "movies.tmp" + job.id);
        File fSr = new File(dir, "series.tmp" + job.id);
        JsonlWriter chW = null, mvW = null, srW = null;
        boolean committed = false;
        try {
            chW = new JsonlWriter(fCh);
            final JsonlWriter fch = chW;
            final int[] chCount = {0};
            final int[] T = {100};
            readArrayOf(job, Q + "get_live_streams", "Buscando canais…", new StreamItem() {
                public void onItem(int n, Map<String, String> f) throws Exception {
                    chCount[0]++;
                    T[0]++;
                    String key = f.get("category_id") == null ? "" : f.get("category_id");
                    Cat cat = liveCats.get(key);
                    if (cat == null) { cat = new Cat(); cat.g = "Outros"; cat.i = 100000; }
                    String sid = bId(f.get("stream_id"));
                    StringBuilder sb = new StringBuilder(280);
                    sb.append("{\"id\":\"c").append(sid).append("\",\"type\":\"live\",\"number\":").append(T[0]);
                    sb.append(",\"name\":"); jstr(sb, f.get("name") == null ? "" : f.get("name"));
                    sb.append(",\"genre\":"); jstr(sb, cat.g);
                    sb.append(",\"gi\":").append(cat.i);
                    sb.append(",\"poster\":"); jstr(sb, f.get("stream_icon") == null ? "" : f.get("stream_icon"));
                    sb.append(",\"stream\":"); jstr(sb, base + "/live/" + user + "/" + pass + "/" + sid + ".ts");
                    sb.append(",\"now\":\"\",\"next\":\"\",\"progress\":0}");
                    fch.add(sb.toString());
                }
            });
            chW.close();
            chW = null;

            postProg(job, "phase", "Buscando filmes…", 0, -1);
            final Map<String, Cat> vodCats = readCategories(job, Q + "get_vod_categories", "Buscando filmes…");
            mvW = new JsonlWriter(fMv);
            final JsonlWriter fmv = mvW;
            final int[] mvCount = {0};
            readArrayOf(job, Q + "get_vod_streams", "Buscando filmes…", new StreamItem() {
                public void onItem(int n, Map<String, String> f) throws Exception {
                    mvCount[0]++;
                    String key = f.get("category_id") == null ? "" : f.get("category_id");
                    Cat cat = vodCats.get(key);
                    if (cat == null) { cat = new Cat(); cat.g = "Outros"; cat.i = 100000; }
                    String sid = bId(f.get("stream_id"));
                    String nm = f.get("name") == null ? "" : f.get("name");
                    Integer yy = xYear(nm);
                    boolean yearNull = false;
                    long yearVal = 0;
                    if (yy != null) yearVal = yy.intValue();
                    else {
                        long y2 = num0(f.get("year"));
                        if (y2 != 0) yearVal = y2; else yearNull = true;
                    }
                    StringBuilder sb = new StringBuilder(340);
                    sb.append("{\"id\":\"m").append(sid).append("\",\"type\":\"movie\",\"title\":"); jstr(sb, xTitle(nm));
                    sb.append(",\"year\":");
                    if (yearNull) sb.append("null"); else sb.append(yearVal);
                    sb.append(",\"genre\":"); jstr(sb, cat.g);
                    sb.append(",\"gi\":").append(cat.i);
                    sb.append(",\"poster\":"); jstr(sb, f.get("stream_icon") == null ? "" : f.get("stream_icon"));
                    sb.append(",\"stream\":"); jstr(sb, base + "/movie/" + user + "/" + pass + "/" + sid + "." + xExt(f.get("container_extension")));
                    sb.append(",\"plot\":"); jstr(sb, f.get("plot") == null ? "" : f.get("plot"));
                    sb.append(",\"added\":").append(numL(f.get("added"))).append("}");
                    fmv.add(sb.toString());
                }
            });
            mvW.close();
            mvW = null;

            postProg(job, "phase", "Buscando séries…", 0, -1);
            final Map<String, Cat> serCats = readCategories(job, Q + "get_series_categories", "Buscando séries…");
            srW = new JsonlWriter(fSr);
            final JsonlWriter fsr = srW;
            final int[] srCount = {0};
            readArrayOf(job, Q + "get_series", "Buscando séries…", new StreamItem() {
                public void onItem(int n, Map<String, String> f) throws Exception {
                    srCount[0]++;
                    String key = f.get("category_id") == null ? "" : f.get("category_id");
                    Cat cat = serCats.get(key);
                    if (cat == null) { cat = new Cat(); cat.g = "Outros"; cat.i = 100000; }
                    String sid = bId(f.get("series_id"));
                    String nm = f.get("name") == null ? "" : f.get("name");
                    Integer yy = xYear(nm);
                    long added = numL(f.get("last_modified"));
                    if (added == 0) added = numL(f.get("added"));
                    StringBuilder sb = new StringBuilder(460);
                    sb.append("{\"id\":\"s").append(sid).append("\",\"type\":\"series\",\"title\":"); jstr(sb, xTitle(nm));
                    sb.append(",\"name\":"); jstr(sb, nm);
                    sb.append(",\"year\":");
                    if (yy == null) sb.append("null"); else sb.append(yy.intValue());
                    sb.append(",\"genre\":"); jstr(sb, cat.g);
                    sb.append(",\"gi\":").append(cat.i);
                    sb.append(",\"poster\":"); jstr(sb, f.get("cover") == null ? "" : f.get("cover"));
                    sb.append(",\"plot\":"); jstr(sb, f.get("plot") == null ? "" : f.get("plot"));
                    sb.append(",\"episodes\":[],\"seasons\":0,\"added\":").append(added);
                    sb.append(",\"_xt\":{\"api\":"); jstr(sb, Q);
                    sb.append(",\"base\":"); jstr(sb, base);
                    sb.append(",\"user\":"); jstr(sb, user);
                    sb.append(",\"pass\":"); jstr(sb, pass);
                    sb.append(",\"id\":"); jstr(sb, sid);
                    sb.append("}}");
                    fsr.add(sb.toString());
                }
            });
            srW.close();
            srW = null;

            int totalItems = chCount[0] + mvCount[0] + srCount[0];
            if (totalItems == 0) throw new JobFail(MSG_XT_EMPTY);
            postProg(job, "phase", "Salvando lista…", 0, -1);

            DoneInfo info = new DoneInfo();
            info.channels = chCount[0];
            info.movies = mvCount[0];
            info.series = srCount[0];
            info.items = totalItems;
            info.bytes = job.bytesTotal;
            info.ms = System.currentTimeMillis() - t0;
            String meta = "{\"v\":1,\"kind\":\"xtream\",\"counts\":{\"channels\":" + info.channels + ",\"movies\":" + info.movies + ",\"series\":" + info.series
                + "},\"items\":" + totalItems + ",\"bytes\":" + info.bytes + ",\"updatedAt\":" + System.currentTimeMillis() + "}";
            commit(job, dir, new File[]{fCh, fMv, fSr}, new String[]{"channels.jsonl", "movies.jsonl", "series.jsonl"}, meta);
            committed = true;
            return info;
        } finally {
            try { if (chW != null) chW.abort(); } catch (Exception ignored) {}
            try { if (mvW != null) mvW.abort(); } catch (Exception ignored) {}
            try { if (srW != null) srW.abort(); } catch (Exception ignored) {}
            if (!committed) { fCh.delete(); fMv.delete(); fSr.delete(); }
        }
    }

    private int xtreamAuth(Job job, String authUrl) throws Exception {
        HttpURLConnection conn = openGet(job, authUrl, 20000, 60000);
        Counter c = null;
        try {
            int st = conn.getResponseCode();
            if (st < 200 || st >= 300) throw new JobFail(MSG_XT_HTTP + st + ".");
            c = new Counter(job, conn, -1, 0, null);
            JsonReader jr = new JsonReader(new InputStreamReader(c, UTF8));
            jr.setLenient(true);
            int result = AUTH_NOT;
            try {
                JsonToken t = jr.peek();
                if (t == JsonToken.BEGIN_ARRAY) {
                    jr.beginArray();
                    boolean any = false;
                    while (jr.hasNext()) { jr.skipValue(); any = true; }
                    jr.endArray();
                    result = any ? AUTH_NOT : AUTH_EMPTY;
                } else if (t == JsonToken.BEGIN_OBJECT) {
                    jr.beginObject();
                    while (jr.hasNext()) {
                        String name = jr.nextName();
                        if ("user_info".equals(name)) {
                            JsonToken ut = jr.peek();
                            if (ut == JsonToken.BEGIN_OBJECT) {
                                jr.beginObject();
                                String status = "", auth = "";
                                while (jr.hasNext()) {
                                    String n2 = jr.nextName();
                                    if ("status".equals(n2)) status = jrStr(jr);
                                    else if ("auth".equals(n2)) auth = jrStr(jr);
                                    else jr.skipValue();
                                }
                                jr.endObject();
                                String sl = status.toLowerCase(Locale.ROOT);
                                if (sl.contains("expired") || sl.contains("banned") || sl.contains("disabled") || sl.contains("inactive")) result = AUTH_INACTIVE;
                                else if ("1".equals(auth) || "true".equalsIgnoreCase(auth)) result = AUTH_OK;
                                else result = AUTH_BAD;
                            } else if (ut == JsonToken.BEGIN_ARRAY) {
                                jr.beginArray();
                                boolean any = false;
                                while (jr.hasNext()) { jr.skipValue(); any = true; }
                                jr.endArray();
                                if (result == AUTH_NOT) result = any ? AUTH_NOT : AUTH_EMPTY;
                            } else {
                                jr.skipValue();
                            }
                        } else {
                            jr.skipValue();
                        }
                    }
                    jr.endObject();
                } else {
                    jr.skipValue();
                }
            } catch (Exception e) {
                if (job.cancelled) throw new Cancelled();
                throw new JobFail(MSG_XT_NOT);
            }
            return result;
        } finally {
            try { if (c != null) c.close(); } catch (Exception ignored) {}
            try { conn.disconnect(); } catch (Exception ignored) {}
        }
    }

    private Map<String, Cat> readCategories(Job job, String url, String phase) throws Exception {
        final Map<String, Cat> map = new HashMap<String, Cat>();
        final int[] idx = {0};
        readArrayOf(job, url, phase, new StreamItem() {
            public void onItem(int n, Map<String, String> f) throws Exception {
                Cat c = new Cat();
                String nm = f.get("category_name");
                c.g = xCatName(nm == null ? "" : nm);
                c.i = idx[0]++;
                String key = f.get("category_id") == null ? "" : f.get("category_id");
                map.put(key, c);
            }
        });
        return map;
    }

    private int readArrayOf(Job job, String url, String phase, StreamItem handler) throws Exception {
        HttpURLConnection conn = openGet(job, url, 20000, 60000);
        Counter c = null;
        try {
            int st = conn.getResponseCode();
            if (st < 200 || st >= 300) throw new JobFail(MSG_XT_HTTP + st + ".");
            c = new Counter(job, conn, -1, 2, phase);
            JsonReader jr = new JsonReader(new InputStreamReader(c, UTF8));
            jr.setLenient(true);
            int n = 0;
            long lastP = 0;
            try {
                if (jr.peek() == JsonToken.BEGIN_ARRAY) {
                    jr.beginArray();
                    while (jr.hasNext()) {
                        if (job.cancelled) throw new Cancelled();
                        if (jr.peek() != JsonToken.BEGIN_OBJECT) { jr.skipValue(); continue; }
                        jr.beginObject();
                        HashMap<String, String> fields = new HashMap<String, String>();
                        while (jr.hasNext()) {
                            String name = jr.nextName();
                            fields.put(name, jrStr(jr));
                        }
                        jr.endObject();
                        n++;
                        handler.onItem(n, fields);
                        long now = System.currentTimeMillis();
                        if (now - lastP >= 400) {
                            lastP = now;
                            postProg(job, "items", phase + " " + n, c.count, -1);
                        }
                    }
                    jr.endArray();
                } else {
                    jr.skipValue();
                }
            } catch (Cancelled ce) {
                throw ce;
            } catch (JobFail jf) {
                throw jf;
            } catch (Exception e) {
                if (job.cancelled) throw new Cancelled();
                throw new JobFail(MSG_XT_NOT);
            }
            return n;
        } finally {
            try { if (c != null) c.close(); } catch (Exception ignored) {}
            try { conn.disconnect(); } catch (Exception ignored) {}
        }
    }

    // ================= HTTP =================

    private HttpURLConnection openGet(Job job, String urlStr, int connectMs, int readMs) throws Exception {
        String netMsg = "m3u".equals(job.kind) ? MSG_NET : MSG_XT_NET;
        URL first;
        try { first = new URL(urlStr); } catch (Exception e) { throw new JobFail(netMsg); }
        String proto = first.getProtocol() == null ? "" : first.getProtocol().toLowerCase(Locale.ROOT);
        if (!proto.equals("http") && !proto.equals("https")) throw new JobFail(netMsg);

        Exception last;
        try {
            return openOnce(job, urlStr, connectMs, readMs, false);
        } catch (Cancelled c) {
            throw c;
        } catch (JobFail jf) {
            throw jf;
        } catch (SocketTimeoutException te) {
            throw te;
        } catch (Exception e) {
            if (job.cancelled) throw new Cancelled();
            last = e;
        }

        // certificado proprio/vencido ou nome diferente do certificado: repete aceitando o certificado do servidor
        if ("https".equals(proto) || isTlsErr(last)) {
            try {
                Log.i(TAG, "[NTMax] ingest retry kind=" + job.kind + " id=" + job.listId + " why=tls host=" + hostOf(urlStr));
                return openOnce(job, urlStr, connectMs, readMs, true);
            } catch (Cancelled c) {
                throw c;
            } catch (JobFail jf) {
                throw jf;
            } catch (SocketTimeoutException te) {
                throw te;
            } catch (Exception e2) {
                if (job.cancelled) throw new Cancelled();
                last = e2;
            }
        }

        // o painel pode estar no outro esquema na mesma porta (http <-> https)
        boolean toHttps = "http".equals(proto);
        String alt = swapScheme(first, toHttps ? "https" : "http");
        if (alt != null) {
            try {
                Log.i(TAG, "[NTMax] ingest retry kind=" + job.kind + " id=" + job.listId + " why=scheme-" + (toHttps ? "https" : "http") + " host=" + hostOf(alt));
                return openOnce(job, alt, connectMs, readMs, toHttps);
            } catch (Cancelled c) {
                throw c;
            } catch (JobFail jf) {
                throw jf;
            } catch (SocketTimeoutException te) {
                throw te;
            } catch (Exception e3) {
                if (job.cancelled) throw new Cancelled();
                last = e3;
            }
        }
        throw last;
    }

    private HttpURLConnection openOnce(Job job, String urlStr, int connectMs, int readMs, boolean trustAll) throws Exception {
        String cur = urlStr;
        for (int hop = 0; hop < 6; hop++) {
            if (job.cancelled) throw new Cancelled();
            URL u;
            try { u = new URL(cur); } catch (Exception e) { throw new JobFail("m3u".equals(job.kind) ? MSG_NET : MSG_XT_NET); }
            String proto = u.getProtocol() == null ? "" : u.getProtocol().toLowerCase(Locale.ROOT);
            if (!proto.equals("http") && !proto.equals("https")) throw new JobFail("m3u".equals(job.kind) ? MSG_NET : MSG_XT_NET);
            HttpURLConnection c = openConn(u, trustAll);
            c.setConnectTimeout(connectMs);
            c.setReadTimeout(readMs);
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setRequestProperty("User-Agent", "okhttp/4.9.0");
            c.setRequestProperty("Accept", "*/*");
            c.setRequestProperty("Accept-Encoding", "identity");
            job.conn = c;
            if (job.cancelled) { try { c.disconnect(); } catch (Exception ignored) {} throw new Cancelled(); }
            int st;
            try {
                st = c.getResponseCode();
            } catch (SocketTimeoutException te) {
                try { c.disconnect(); } catch (Exception ignored) {}
                throw te;
            } catch (IOException io) {
                try { c.disconnect(); } catch (Exception ignored) {}
                if (job.cancelled) throw new Cancelled();
                throw io;
            }
            if (st == 301 || st == 302 || st == 303 || st == 307 || st == 308) {
                String loc = c.getHeaderField("Location");
                try { c.disconnect(); } catch (Exception ignored) {}
                if (loc == null || loc.trim().length() == 0) throw new JobFail("m3u".equals(job.kind) ? MSG_NET : MSG_XT_NET);
                URL next = new URL(u, loc.trim());
                cur = next.toString();
                continue;
            }
            return c;
        }
        throw new JobFail("m3u".equals(job.kind) ? MSG_NET : MSG_XT_NET);
    }

    private static HttpURLConnection openConn(URL u, boolean trustAll) throws Exception {
        String proto = u.getProtocol() == null ? "" : u.getProtocol().toLowerCase(Locale.ROOT);
        if (!trustAll || !"https".equals(proto)) return (HttpURLConnection) u.openConnection();
        javax.net.ssl.SSLContext sc = javax.net.ssl.SSLContext.getInstance("TLS");
        sc.init(null, new javax.net.ssl.TrustManager[]{new javax.net.ssl.X509TrustManager() {
            public java.security.cert.X509Certificate[] getAcceptedIssuers() { return new java.security.cert.X509Certificate[0]; }
            public void checkClientTrusted(java.security.cert.X509Certificate[] chain, String authType) {}
            public void checkServerTrusted(java.security.cert.X509Certificate[] chain, String authType) {}
        }}, new java.security.SecureRandom());
        javax.net.ssl.HttpsURLConnection hc = (javax.net.ssl.HttpsURLConnection) u.openConnection();
        hc.setSSLSocketFactory(sc.getSocketFactory());
        hc.setHostnameVerifier(new javax.net.ssl.HostnameVerifier() {
            public boolean verify(String hostname, javax.net.ssl.SSLSession session) { return true; }
        });
        return hc;
    }

    private static boolean isTlsErr(Throwable e) {
        Throwable t = e;
        for (int i = 0; t != null && i < 12; i++) {
            if (t instanceof javax.net.ssl.SSLException || t instanceof java.security.cert.CertificateException) return true;
            String n = t.getClass().getSimpleName();
            if (n.indexOf("SSL") >= 0 || n.indexOf("Cert") >= 0) return true;
            Throwable c = t.getCause();
            if (c == t) break;
            t = c;
        }
        return false;
    }

    private static String swapScheme(URL u, String toProto) {
        try {
            String file = u.getFile() == null ? "/" : u.getFile();
            int port = u.getPort() != -1 ? u.getPort() : ("https".equals(toProto) ? 443 : 80);
            return new URL(toProto, u.getHost(), port, file).toString();
        } catch (Exception e) {
            return null;
        }
    }

    private final class Counter extends InputStream {
        private final InputStream in;
        private final Job job;
        private final long total;
        private final int mode; // 0 nenhum, 1 download M3U, 2 Xtream (rotulo + bytes)
        private final String label;
        long count = 0;
        private long lastProg = 0, speedT, speedBytes;

        Counter(Job job, HttpURLConnection conn, long total, int mode, String label) throws IOException {
            this.job = job;
            this.total = total;
            this.mode = mode;
            this.label = label;
            this.in = conn.getInputStream();
            long now = System.currentTimeMillis();
            this.lastProg = now;
            this.speedT = now;
            this.speedBytes = 0;
        }
        @Override public int read() throws IOException {
            if (job.cancelled) throw new IOException("cancelled");
            int b = in.read();
            if (b >= 0) { count++; maybeProg(); }
            return b;
        }
        @Override public int read(byte[] b, int off, int len) throws IOException {
            if (job.cancelled) throw new IOException("cancelled");
            int n = in.read(b, off, len);
            if (n > 0) { count += n; maybeProg(); }
            return n;
        }
        private void maybeProg() {
            if (mode == 0) return;
            long now = System.currentTimeMillis();
            if (now - lastProg < 400) return;
            lastProg = now;
            if (mode == 2) {
                postProg(job, "download", label + " " + fmtSize(count), count, -1);
            } else {
                long dt = now - speedT;
                double speed = dt > 0 ? (count - speedBytes) * 1000.0 / dt : 0;
                speedT = now;
                speedBytes = count;
                postProg(job, "download", downloadText(count, total, speed), count, total);
            }
        }
        @Override public void close() throws IOException {
            try { job.bytesTotal += count; } catch (Exception ignored) {}
            in.close();
        }
    }

    private static Charset charsetOf(String contentType) {
        if (contentType != null) {
            String low = contentType.toLowerCase(Locale.ROOT);
            int i = low.indexOf("charset=");
            if (i >= 0) {
                String cs = contentType.substring(i + 8).trim();
                int semi = cs.indexOf(';');
                if (semi >= 0) cs = cs.substring(0, semi);
                cs = cs.trim().replace("\"", "").replace("'", "");
                try { if (Charset.isSupported(cs)) return Charset.forName(cs); } catch (Exception ignored) {}
            }
        }
        return UTF8;
    }

    private static String fmtSize(long n) {
        if (n < 1048576L) return Math.round(n / 1024.0) + " KB";
        return String.format(Locale.US, "%.1f", n / 1048576.0).replace('.', ',') + " MB";
    }

    private static String fmtSpeed(double bps) {
        if (bps >= 1048576.0) return String.format(Locale.US, "%.1f", bps / 1048576.0).replace('.', ',') + " MB/s";
        return Math.round(bps / 1024.0) + " KB/s";
    }

    private static String downloadText(long count, long total, double speed) {
        StringBuilder sb = new StringBuilder("Baixando a lista… ");
        sb.append(fmtSize(count));
        if (total > 0 && count <= total) {
            int pct = (int) Math.floor(count * 100.0 / total);
            if (pct > 100) pct = 100;
            sb.append(" de ").append(fmtSize(total)).append(" (").append(pct).append("%)");
        }
        if (speed > 0) sb.append(" · ").append(fmtSpeed(speed));
        return sb.toString();
    }

    // ================= arquivos =================

    private static boolean isSafeId(String id) {
        if (id == null || id.length() == 0 || id.length() > 64) return false;
        for (int i = 0; i < id.length(); i++) {
            char c = id.charAt(i);
            boolean ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-';
            if (!ok) return false;
        }
        return true;
    }

    private File listDir(String listId) {
        Context c = appCtx;
        if (c == null && web != null && web.getContext() != null) c = web.getContext().getApplicationContext();
        return new File(new File(c.getFilesDir(), "ntlists"), listId);
    }

    private static void deleteTree(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (int i = 0; i < kids.length; i++) deleteTree(kids[i]);
        }
        f.delete();
    }

    private void commit(Job job, File dir, File[] tmps, String[] names, String metaText) throws Exception {
        synchronized (lock) {
            if (current != job || job.cancelled) throw new Cancelled();
        }
        File metaOld = new File(dir, "meta.json");
        metaOld.delete();
        for (int i = 0; i < tmps.length; i++) renameOver(tmps[i], new File(dir, names[i]));
        File metaTmp = new File(dir, "meta.tmp" + job.id);
        FileOutputStream fos = new FileOutputStream(metaTmp);
        try { fos.write(metaText.getBytes(UTF8)); fos.flush(); } finally { try { fos.close(); } catch (Exception ignored) {} }
        renameOver(metaTmp, new File(dir, "meta.json"));
    }

    private static void renameOver(File src, File dst) throws IOException {
        if (src.renameTo(dst)) return;
        if (dst.exists() && dst.delete() && src.renameTo(dst)) return;
        throw new IOException("rename");
    }

    // ================= eventos para o JS =================

    private void postProg(final Job job, final String phase, final String text, final long loaded, final long total) {
        if (job.cancelled) return;
        JSONObject ev = new JSONObject();
        try {
            ev.put("job", job.id);
            ev.put("phase", phase);
            ev.put("text", text);
            ev.put("loaded", loaded);
            ev.put("total", total);
        } catch (Exception ignored) {}
        sendEvent("window.__ntIngestProg", ev);
    }

    private void sendEvent(final String fn, JSONObject ev) {
        if (target == null) return;
        final String json = ev.toString().replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
        final String js = fn + "&&" + fn + "(" + json + ")";
        try {
            new Handler(Looper.getMainLooper()).post(new Runnable() {
                public void run() {
                    WebView w = target;
                    if (w == null) return;
                    try { w.evaluateJavascript(js, null); } catch (Exception e) {
                        Log.i(TAG, "[NTMax] ingest event err " + e.getClass().getSimpleName());
                    }
                }
            });
        } catch (Exception ignored) {}
    }

    private static void disconnect(Job job) {
        HttpURLConnection c = job.conn;
        if (c != null) { try { c.disconnect(); } catch (Exception ignored) {} }
    }

    private static String hostOf(String u) {
        try { return new URL(u).getHost(); } catch (Exception e) { return ""; }
    }

    // ================= JSON =================

    private static String jsQuote(String s) {
        if (s == null) s = "";
        return JSONObject.quote(s).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
    }

    private static void jstr(StringBuilder sb, String s) {
        if (s == null) s = "";
        sb.append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"': sb.append("\\\""); break;
                case '\\': sb.append("\\\\"); break;
                case '\b': sb.append("\\b"); break;
                case '\f': sb.append("\\f"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                case '\u2028': sb.append("\\u2028"); break;
                case '\u2029': sb.append("\\u2029"); break;
                default:
                    if (c < 0x20) {
                        sb.append("\\u");
                        String h = Integer.toHexString(c);
                        for (int k = h.length(); k < 4; k++) sb.append('0');
                        sb.append(h);
                    } else {
                        sb.append(c);
                    }
            }
        }
        sb.append('"');
    }

    private static final class JsonlWriter {
        private final OutputStream out;
        private final ArrayList<String> items = new ArrayList<String>();
        private int size = 0;
        private boolean closed = false;
        JsonlWriter(File f) throws IOException {
            out = new BufferedOutputStream(new FileOutputStream(f), 65536);
        }
        void add(String json) throws IOException {
            items.add(json);
            size += json.length() + 1;
            if (items.size() >= 64 || size >= 131072) flush();
        }
        void flush() throws IOException {
            if (items.isEmpty()) return;
            StringBuilder line = new StringBuilder(size + 4);
            line.append('[');
            for (int i = 0; i < items.size(); i++) {
                if (i > 0) line.append(',');
                line.append(items.get(i));
            }
            line.append("]\n");
            out.write(line.toString().getBytes(UTF8));
            items.clear();
            size = 0;
        }
        void close() throws IOException {
            if (closed) return;
            closed = true;
            flush();
            out.close();
        }
        void abort() {
            if (closed) return;
            closed = true;
            try { out.close(); } catch (Exception ignored) {}
        }
    }

    private static final class PosOutputStream extends FilterOutputStream {
        long pos = 0;
        PosOutputStream(OutputStream out) { super(out); }
        @Override public void write(int b) throws IOException { out.write(b); pos++; }
        @Override public void write(byte[] b, int off, int len) throws IOException { out.write(b, off, len); pos += len; }
        @Override public void close() throws IOException {
            try { out.flush(); } catch (Exception ignored) {}
            out.close();
        }
    }

    // ================= texto (mesmas regras do ntmath.js) =================

    private static final String WS_INNER = "\\s\\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF";
    private static final String WSC = "[" + WS_INNER + "]";
    private static final int FL_I = Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;

    private static final Pattern P_ATTR = Pattern.compile("([a-zA-Z0-9_-]+)" + WSC + "*=" + WSC + "*\"([^\"]*)\"");
    private static final Pattern P_BRACKETS = Pattern.compile("\\[[^\\]]*\\]|\\([^)]*\\)|\\{[^}]*\\}");
    private static final Pattern P_QUALITY = Pattern.compile("\\b(1080p|720p|480p|360p|2160p|4k|uhd|fhd|hd|sd|hq|hdtv|web-?dl|webrip|bluray|brrip|dvdrip|h264|x264|h265|x265|hevc|aac|ac3|dual|dual[ -]?audio|dublado|legendado|dublada|legendada|dub|leg)\\b", FL_I);
    private static final Pattern P_MULTI_WS = Pattern.compile(WSC + "+");
    private static final Pattern P_EDGE_LEAD = Pattern.compile("^[" + WS_INNER + "\\-\\u2013\\u2014_:|.\\u00B7]+");
    private static final Pattern P_EDGE_TRAIL = Pattern.compile("[" + WS_INNER + "\\-\\u2013\\u2014_:|.\\u00B7]+$");
    private static final Pattern P_YEAR_NOBOUND = Pattern.compile("(19|20)\\d{2}");
    private static final Pattern P_YEAR_PARENS = Pattern.compile("\\((\\d{4})\\)");
    private static final Pattern P_GRP_SERIES = Pattern.compile("s[e\\u00E9]ries?|seriados?|novelas?|animes?|desenhos?", FL_I);
    private static final Pattern P_URL_SERIES = Pattern.compile("/(series|serie|s[e\\u00E9]rie|tvshows?|tv-shows?)/", FL_I);
    private static final Pattern P_GRP_MOVIE = Pattern.compile("filmes?|movies?|vod|lan[c\\u00E7]amentos?|cinema", FL_I);
    private static final Pattern P_URL_MOVIE = Pattern.compile("/(movie|movies|filmes?|vod|film)/", FL_I);
    private static final Pattern P_URL_LIVE = Pattern.compile("/live/", FL_I);
    private static final Pattern P_URL_LIVE_EXT = Pattern.compile("\\.(ts|m3u8)(\\?|#|$)", FL_I);
    private static final Pattern P_FILE_MOVIE = Pattern.compile("\\.(mp4|mkv|avi|mov|m4v|webm|flv|wmv|mpg|mpeg|ogm)(\\?|#|$)", FL_I);
    private static final Pattern P_CAT_PREFIX = Pattern.compile("^(filmes?|movies?|vod|s[e\\u00E9]ries?|canais|canal|tv|ao vivo|live)" + WSC + "*[|:\\-]" + WSC + "*", FL_I);
    private static final Pattern P_EP_FALLBACK = Pattern.compile("\\b(?:Ep\\.?|Epis[o\\u00F3]dio|Cap[i\\u00ED]tulo|Episode)" + WSC + "*(\\d{1,3})\\b", FL_I);
    private static final Pattern[] EP_PATTERNS = new Pattern[]{
        Pattern.compile("\\bS(\\d{1,2})" + WSC + "*[.\\-_ ]?" + WSC + "*E(\\d{1,3})\\b", FL_I),
        Pattern.compile("\\bT(\\d{1,2})" + WSC + "*[.\\-_ ]?" + WSC + "*Ep\\.?" + WSC + "*(\\d{1,3})\\b", FL_I),
        Pattern.compile("(?:^|" + WSC + ")(\\d{1,2})x(\\d{1,3})(?=" + WSC + "|$|\\.|\\[|\\()", FL_I),
        Pattern.compile("\\b(?:Temporada|Season)" + WSC + "*(\\d{1,2})\\b[\\s\\S]*?\\b(?:Ep(?:is[o\\u00F3]dio)?|Cap[i\\u00ED]tulo|Episode)\\.?" + WSC + "*(\\d{1,3})\\b", FL_I)
    };

    // ---- atalhos equivalentes aos padroes acima, sem regex/realocacao no laco do M3U ----

    private static boolean charEqCI(char a, char b) {
        if (a == b) return true;
        if (a < 128 && b < 128) {
            if (a >= 'A' && a <= 'Z') a = (char) (a + 32);
            if (b >= 'A' && b <= 'Z') b = (char) (b + 32);
            return a == b;
        }
        return Character.toLowerCase(a) == Character.toLowerCase(b);
    }

    private static boolean containsCI(String hay, String needleLower) {
        int n = hay.length(), m = needleLower.length();
        if (m == 0) return true;
        char first = needleLower.charAt(0);
        outer:
        for (int i = 0; i + m <= n; i++) {
            if (!charEqCI(hay.charAt(i), first)) continue;
            for (int j = 1; j < m; j++) {
                if (!charEqCI(hay.charAt(i + j), needleLower.charAt(j))) continue outer;
            }
            return true;
        }
        return false;
    }

    private static boolean startsWithCI(String s, String prefix) {
        int m = prefix.length();
        if (s.length() < m) return false;
        for (int i = 0; i < m; i++) if (!charEqCI(s.charAt(i), prefix.charAt(i))) return false;
        return true;
    }

    private static final String[] URL_SERIES_P = {"/series/", "/serie/", "/s\u00E9rie/", "/tvshow/", "/tvshows/", "/tv-show/", "/tv-shows/"};
    private static final String[] URL_MOVIE_P = {"/movie/", "/movies/", "/filme/", "/filmes/", "/vod/", "/film/"};
    private static final String[] URL_LIVE_EXT = {"ts", "m3u8"};
    private static final String[] FILE_MOVIE_EXT = {"mp4", "mkv", "avi", "mov", "m4v", "webm", "flv", "wmv", "mpg", "mpeg", "ogm"};

    private static boolean urlIsSeries(String u) {
        for (int i = 0; i < URL_SERIES_P.length; i++) if (containsCI(u, URL_SERIES_P[i])) return true;
        return false;
    }

    private static boolean urlIsMovie(String u) {
        for (int i = 0; i < URL_MOVIE_P.length; i++) if (containsCI(u, URL_MOVIE_P[i])) return true;
        return false;
    }

    private static boolean urlIsLive(String u) {
        return containsCI(u, "/live/") || hasExtEnd(u, URL_LIVE_EXT);
    }

    private static boolean urlIsFileMovie(String u) {
        return hasExtEnd(u, FILE_MOVIE_EXT);
    }

    private static boolean hasExtEnd(String u, String[] exts) {
        int n = u.length();
        for (int i = 0; i < n; i++) {
            if (u.charAt(i) != '.') continue;
            for (int e = 0; e < exts.length; e++) {
                String x = exts[e];
                int end = i + 1 + x.length();
                if (end > n) continue;
                boolean same = true;
                for (int j = 0; j < x.length(); j++) {
                    char c = u.charAt(i + 1 + j);
                    if (c >= 'A' && c <= 'Z') c = (char) (c + 32);
                    if (c != x.charAt(j)) { same = false; break; }
                }
                if (!same) continue;
                if (end == n || u.charAt(end) == '?' || u.charAt(end) == '#') return true;
            }
        }
        return false;
    }

    private static boolean isKeyChar(char c) {
        return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_' || c == '-';
    }

    private static boolean keyEq(String s, int off, int len, String low) {
        if (len != low.length()) return false;
        for (int i = 0; i < len; i++) {
            char c = s.charAt(off + i);
            if (c >= 'A' && c <= 'Z') c = (char) (c + 32);
            if (c != low.charAt(i)) return false;
        }
        return true;
    }

    // mesmo resultado de P_ATTR.find() em sequencia, guardando so tvg-name (0), tvg-logo (1) e group-title (2); o ultimo vence
    private static void scanExtInfAttrs(String hd, String[] out) {
        int n = hd.length(), i = 0;
        while (i < n) {
            int eq = hd.indexOf('=', i);
            if (eq < 0) return;
            int k = eq - 1;
            while (k >= i && isJsWs(hd.charAt(k))) k--;
            int keyEnd = k + 1;
            while (k >= i && isKeyChar(hd.charAt(k))) k--;
            int keyStart = k + 1;
            int q = eq + 1;
            while (q < n && isJsWs(hd.charAt(q))) q++;
            if (keyEnd > keyStart && q < n && hd.charAt(q) == '"') {
                int close = hd.indexOf('"', q + 1);
                if (close >= 0) {
                    int klen = keyEnd - keyStart;
                    if (keyEq(hd, keyStart, klen, "tvg-name")) out[0] = hd.substring(q + 1, close);
                    else if (keyEq(hd, keyStart, klen, "tvg-logo")) out[1] = hd.substring(q + 1, close);
                    else if (keyEq(hd, keyStart, klen, "group-title")) out[2] = hd.substring(q + 1, close);
                    i = close + 1;
                    continue;
                }
            }
            i = eq + 1;
        }
    }

    // EP_PATTERNS/P_EP_FALLBACK so casam se houver x/X, "ep", "cap" ou S/T seguido de digito
    private static boolean mayHaveEpisode(String s) {
        int n = s.length();
        for (int i = 0; i < n; i++) {
            char c = s.charAt(i);
            if (c == 'x' || c == 'X') return true;
            if (i + 1 >= n) continue;
            char cl = (c >= 'A' && c <= 'Z') ? (char) (c + 32) : c;
            char d = s.charAt(i + 1);
            char dl = (d >= 'A' && d <= 'Z') ? (char) (d + 32) : d;
            if ((cl == 's' || cl == 't') && dl >= '0' && dl <= '9') return true;
            if (cl == 'e' && dl == 'p') return true;
            if (cl == 'c' && dl == 'a' && i + 2 < n) {
                char e3 = s.charAt(i + 2);
                if (e3 == 'p' || e3 == 'P') return true;
            }
        }
        return false;
    }

    private static boolean isJsWs(char c) {
        return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f' || c == 0x0B
            || c == '\u00A0' || c == '\u1680' || (c >= '\u2000' && c <= '\u200A')
            || c == '\u2028' || c == '\u2029' || c == '\u202F' || c == '\u205F' || c == '\u3000' || c == '\uFEFF';
    }

    private static String jsTrim(String s) {
        if (s == null) return "";
        int a = 0, b = s.length();
        while (a < b && isJsWs(s.charAt(a))) a++;
        while (b > a && isJsWs(s.charAt(b - 1))) b--;
        return (a == 0 && b == s.length()) ? s : s.substring(a, b);
    }

    private static String stripLeadingWs(String s) {
        int a = 0;
        while (a < s.length() && isJsWs(s.charAt(a))) a++;
        return s.substring(a);
    }

    private static void appendHead(StringBuilder head, String s) {
        int room = 604 - head.length();
        if (room <= 0) return;
        if (s.length() > room) head.append(s, 0, room);
        else head.append(s);
    }

    private static String headError(String h) {
        if (h.indexOf("#extm3u") < 0 && h.indexOf("#extinf") < 0) {
            if (h.indexOf("<html") >= 0 || h.indexOf("<!doctype") >= 0) return MSG_HTML;
            if (h.indexOf("#ext-x-") >= 0) return MSG_HLS_CH;
            return MSG_NOEXTM3U;
        }
        return null;
    }

    private static String safeLogo(String v) {
        String u = jsTrim(v);
        if (u.length() == 0) return "";
        if (u.regionMatches(true, 0, "http://", 0, 7) || u.regionMatches(true, 0, "https://", 0, 8) || u.regionMatches(true, 0, "data:image/", 0, 11)) return u;
        return "";
    }

    private static String lastSegment(String url) {
        String s = url;
        int q = s.indexOf('?');
        if (q >= 0) s = s.substring(0, q);
        int h = s.indexOf('#');
        if (h >= 0) s = s.substring(0, h);
        int slash = s.lastIndexOf('/');
        return slash >= 0 ? s.substring(slash + 1) : s;
    }

    private static int hexDigit(char c) {
        if (c >= '0' && c <= '9') return c - '0';
        if (c >= 'a' && c <= 'f') return c - 'a' + 10;
        if (c >= 'A' && c <= 'F') return c - 'A' + 10;
        return -1;
    }

    private static String jsDecodeURIComponent(String s) {
        if (s == null) return null;
        StringBuilder sb = new StringBuilder(s.length());
        int i = 0, n = s.length();
        while (i < n) {
            char c = s.charAt(i);
            if (c != '%') { sb.append(c); i++; continue; }
            ByteArrayOutputStream bb = new ByteArrayOutputStream();
            while (i < n && s.charAt(i) == '%') {
                if (i + 2 >= n) return null;
                int h = hexDigit(s.charAt(i + 1));
                int l = hexDigit(s.charAt(i + 2));
                if (h < 0 || l < 0) return null;
                bb.write((h << 4) | l);
                i += 3;
            }
            try {
                CharsetDecoder dec = UTF8.newDecoder()
                    .onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT);
                sb.append(dec.decode(ByteBuffer.wrap(bb.toByteArray())));
            } catch (Exception e) {
                return null;
            }
        }
        return sb.toString();
    }

    private static String norm(String s) {
        if (s == null) return "";
        String d = Normalizer.normalize(s, Normalizer.Form.NFD).replaceAll("[\\u0300-\\u036f]", "");
        return d.toLowerCase(Locale.ROOT);
    }

    private static String cleanTitle(String s) {
        if (s == null) s = "";
        if (s.indexOf('[') >= 0 || s.indexOf('(') >= 0 || s.indexOf('{') >= 0) s = P_BRACKETS.matcher(s).replaceAll(" ");
        s = P_QUALITY.matcher(s).replaceAll(" ");
        s = P_MULTI_WS.matcher(s).replaceAll(" ");
        s = P_EDGE_LEAD.matcher(s).replaceFirst("");
        s = P_EDGE_TRAIL.matcher(s).replaceFirst("");
        return jsTrim(s);
    }

    private static int yearOf(String s) {
        if (s == null) return 0;
        Matcher m = P_YEAR_NOBOUND.matcher(s);
        if (m.find()) {
            try { return Integer.parseInt(m.group(0)); } catch (Exception e) { return 0; }
        }
        return 0;
    }

    private static int parseIntSafe(String g) {
        if (g == null || g.length() == 0) return 0;
        try { return Integer.parseInt(g); } catch (Exception e) { return 0; }
    }

    private static int[] matchEpisode(String s) {
        if (s == null) s = "";
        for (int i = 0; i < EP_PATTERNS.length; i++) {
            Matcher m = EP_PATTERNS[i].matcher(s);
            if (m.find()) {
                int number = parseIntSafe(m.group(2));
                if (number > 0) {
                    int season = Math.max(1, parseIntSafe(m.group(1)));
                    return new int[]{season, number, m.start(), m.end() - m.start()};
                }
            }
        }
        Matcher f = P_EP_FALLBACK.matcher(s);
        if (f.find()) {
            int n2 = parseIntSafe(f.group(1));
            if (n2 > 0) return new int[]{1, n2, f.start(), f.end() - f.start()};
        }
        return null;
    }

    private static String bId(String v) {
        String s = v == null ? "" : v;
        s = s.replaceAll("[^A-Za-z0-9_-]", "");
        return s.length() > 40 ? s.substring(0, 40) : s;
    }

    private static String xExt(String v) {
        String s = v == null ? "" : v;
        return s.matches("^[A-Za-z0-9]{1,5}$") ? s : "mp4";
    }

    private static String xCatName(String v) {
        String s = v == null ? "" : v;
        s = P_CAT_PREFIX.matcher(s).replaceFirst("");
        return s.length() == 0 ? "Outros" : s;
    }

    private static Integer xYear(String v) {
        if (v == null) return null;
        Matcher m = P_YEAR_PARENS.matcher(v);
        if (m.find()) {
            try { return Integer.valueOf(m.group(1)); } catch (Exception e) { return null; }
        }
        return null;
    }

    private static String xTitle(String v) {
        String s = v == null ? "" : v;
        s = P_YEAR_PARENS.matcher(s).replaceFirst(" ");
        return jsTrim(s);
    }

    private static long num0(String s) {
        if (s == null) return 0;
        String t = s.trim();
        if (t.length() == 0) return 0;
        try {
            double d = Double.parseDouble(t);
            if (Double.isNaN(d) || Double.isInfinite(d)) return 0;
            return (long) d;
        } catch (Exception e) {
            return 0;
        }
    }

    private static long numL(String s) {
        return num0(s);
    }

    private static String encComp(String s) {
        if (s == null) s = "";
        byte[] b = s.getBytes(UTF8);
        StringBuilder sb = new StringBuilder(b.length * 3);
        for (int i = 0; i < b.length; i++) {
            int c = b[i] & 0xFF;
            boolean plain = (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')
                || c == '-' || c == '_' || c == '.' || c == '!' || c == '~' || c == '*' || c == '\'' || c == '(' || c == ')';
            if (plain) sb.append((char) c);
            else {
                sb.append('%');
                sb.append(Character.toUpperCase(Character.forDigit((c >> 4) & 0xF, 16)));
                sb.append(Character.toUpperCase(Character.forDigit(c & 0xF, 16)));
            }
        }
        return sb.toString();
    }

    // le um valor simples do JsonReader (string/numero/boolean/null) como String; objetos/arrays sao ignorados
    private static String jrStr(JsonReader r) throws IOException {
        JsonToken t = r.peek();
        if (t == JsonToken.NULL) { r.nextNull(); return ""; }
        if (t == JsonToken.BOOLEAN) return r.nextBoolean() ? "true" : "false";
        if (t == JsonToken.NUMBER) return r.nextString();
        if (t == JsonToken.STRING) return r.nextString();
        r.skipValue();
        return "";
    }
}

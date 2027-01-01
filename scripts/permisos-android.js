// Ajusta el proyecto Android: permisos de Bluetooth (impresora), micrófono (búsqueda por voz), notificaciones (recordatorios),
// instalación de actualizaciones, orientación libre, pantalla siempre encendida y pantalla completa.
// Se ejecuta una vez, después de "npx cap add android".
const fs = require('fs');
const path = require('path');
const ruta = 'android/app/src/main/AndroidManifest.xml';
if (!fs.existsSync(ruta)) { console.error('No existe ' + ruta + '. Ejecuta antes: npx cap add android'); process.exit(1); }
let xml = fs.readFileSync(ruta, 'utf8');
const permisos = [
  '<uses-permission android:name="android.permission.BLUETOOTH" />',
  '<uses-permission android:name="android.permission.BLUETOOTH_ADMIN" />',
  '<uses-permission android:name="android.permission.BLUETOOTH_SCAN" android:usesPermissionFlags="neverForLocation" />',
  '<uses-permission android:name="android.permission.BLUETOOTH_CONNECT" />',
  '<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" android:maxSdkVersion="30" />',
  '<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" android:maxSdkVersion="30" />',
  '<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />',
  '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
  '<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" />',
  '<uses-permission android:name="android.permission.RECEIVE_BOOT_COMPLETED" />',
  '<uses-permission android:name="android.permission.RECORD_AUDIO" />',
  '<uses-feature android:name="android.hardware.bluetooth" android:required="false" />',
  '<uses-feature android:name="android.hardware.bluetooth_le" android:required="false" />'
];
let añadidos = 0;
for (const p of permisos) {
  const nombre = p.match(/android:name="([^"]+)"/)[1];
  if (!xml.includes('"' + nombre + '"')) { xml = xml.replace('</manifest>', '    ' + p + '\n</manifest>'); añadidos++; }
}
// Búsqueda por voz: Android 11+ necesita poder ver el servicio de reconocimiento de voz
if (!xml.includes('android.speech.RecognitionService')) {
  xml = xml.replace('</manifest>', '    <queries>\n        <intent>\n            <action android:name="android.speech.RecognitionService" />\n        </intent>\n    </queries>\n</manifest>');
}
// Copias en Google Drive: poder ver si la app Drive está instalada
if (!xml.includes('com.google.android.apps.docs')) {
  const pk = '        <package android:name="com.google.android.apps.docs" />\n';
  xml = xml.includes('</queries>') ? xml.replace(/[ \t]*<\/queries>/, m => pk + m) : xml.replace('</manifest>', '    <queries>\n' + pk + '    </queries>\n</manifest>');
}
// La app gira libremente (vertical u horizontal)
xml = xml.replace(/ android:screenOrientation="[^"]*"/g, '');
xml = xml.replace(/<activity\b/, '<activity android:screenOrientation="fullSensor"');
// Privacidad: los datos de la app (ventas, caja, facturas) no salen en copias de Google ni por cable (adb), y nada sin cifrar (http)
const attrsApp = {
  'android:allowBackup': 'false',
  'android:fullBackupContent': 'false',
  'android:dataExtractionRules': '@xml/sin_copias',
  'android:usesCleartextTraffic': 'false'
};
for (const [k, v] of Object.entries(attrsApp)) {
  const re = new RegExp('\\s' + k + '="[^"]*"', 'g');
  xml = xml.replace(re, '');
  xml = xml.replace(/<application\b/, '<application ' + k + '="' + v + '"');
}
const resXml = path.join('android', 'app', 'src', 'main', 'res', 'xml');
fs.mkdirSync(resXml, { recursive: true });
const excluir = ['root', 'file', 'database', 'sharedpref', 'external'].map(d => '        <exclude domain="' + d + '" path="." />').join('\n');
fs.writeFileSync(path.join(resXml, 'sin_copias.xml'), '<?xml version="1.0" encoding="utf-8"?>\n<data-extraction-rules>\n    <cloud-backup>\n' + excluir + '\n    </cloud-backup>\n    <device-transfer>\n' + excluir + '\n    </device-transfer>\n</data-extraction-rules>\n');
fs.writeFileSync(ruta, xml);
console.log('Permisos añadidos: ' + añadidos);

// Actividad principal: pantalla siempre encendida, pantalla completa y complemento "Instalador" de actualizaciones
const javaDir = path.join(__dirname, '..', 'android', 'app', 'src', 'main', 'java');
const buscarActividad = d => { for (const f of fs.readdirSync(d, { withFileTypes:true })) { const r = path.join(d, f.name); if (f.isDirectory()) { const x = buscarActividad(r); if (x) return x; } else if (f.name === 'MainActivity.java') return r; } return null; };
const act = fs.existsSync(javaDir) ? buscarActividad(javaDir) : null;
if (!act) { console.error('No se encuentra MainActivity.java'); process.exit(1); }
const paquete = (fs.readFileSync(act, 'utf8').match(/^package\s+[^;]+;/m) || [''])[0];
fs.writeFileSync(act, paquete + `

import android.os.Bundle;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(InstaladorPlugin.class);
        registerPlugin(CopiaDrivePlugin.class);
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        pantallaCompleta();
    }
    // Pantalla completa: oculta la barra de arriba y la de navegación (se ven deslizando desde el borde)
    private void pantallaCompleta() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        c.hide(WindowInsetsCompat.Type.systemBars());
        c.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    }
    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) pantallaCompleta();
    }
}
`);
// Instalador de actualizaciones: descarga el APK nuevo de GitHub y abre el instalador de Android
fs.writeFileSync(path.join(path.dirname(act), 'InstaladorPlugin.java'), paquete + `

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.view.WindowManager;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

@CapacitorPlugin(name = "Instalador")
public class InstaladorPlugin extends Plugin {
    // Solo se descargan actualizaciones de GitHub y por https
    private static boolean hostOk(String u) {
        try {
            URL x = new URL(u);
            if (!"https".equals(x.getProtocol())) return false;
            String h = x.getHost().toLowerCase();
            return h.equals("github.com") || h.equals("api.github.com") || h.endsWith(".githubusercontent.com");
        } catch (Exception e) { return false; }
    }
    // Pantalla protegida: sin capturas, grabaciones ni vista previa en apps recientes
    @PluginMethod
    public void pantallaSegura(PluginCall call) {
        boolean on = call.getBoolean("on", false);
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
            call.resolve();
        });
    }
    @PluginMethod
    public void instalar(PluginCall call) {
        String url = call.getString("url");
        if (url == null) { call.reject("sin url"); return; }
        if (!hostOk(url)) { call.reject("destino no autorizado"); return; }
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            Intent ajustes = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            ajustes.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(ajustes);
            JSObject r = new JSObject(); r.put("permiso", false); call.resolve(r); return;
        }
        new Thread(() -> {
            try {
                File apk = new File(getContext().getCacheDir(), "Bettarea-actualizacion.apk");
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setInstanceFollowRedirects(false);
                for (int i = 0; i < 5; i++) { int code = c.getResponseCode(); if (code / 100 != 3) break; String sig = c.getHeaderField("Location"); if (sig == null || !hostOk(sig)) throw new Exception("redirección no autorizada"); c = (HttpURLConnection) new URL(sig).openConnection(); c.setInstanceFollowRedirects(false); }
                long total = c.getContentLengthLong(), hecho = 0; int ultimo = -1;
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(apk)) {
                    byte[] b = new byte[65536]; int n;
                    while ((n = in.read(b)) > 0) {
                        out.write(b, 0, n); hecho += n;
                        int pct = total > 0 ? (int) (hecho * 100 / total) : -1;
                        if (pct != ultimo) { ultimo = pct; JSObject pr = new JSObject(); pr.put("pct", pct); pr.put("bytes", hecho); notifyListeners("progreso", pr); }
                    }
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.setDataAndType(uri, "application/vnd.android.package-archive");
                i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
                JSObject r = new JSObject(); r.put("permiso", true); call.resolve(r);
            } catch (Exception e) { call.reject("descarga: " + e.getMessage()); }
        }).start();
    }
    // Actualización en dos pasos: 1) descargar (sin abrir nada) · 2) abrir el instalador con el archivo ya descargado
    private File apkDe(String v) { return new File(getContext().getCacheDir(), "Bettarea-" + (v == null ? "x" : v.replaceAll("[^0-9A-Za-z.]", "")) + ".apk"); }
    @PluginMethod
    public void hayDescarga(PluginCall call) {
        File f = apkDe(call.getString("version"));
        JSObject r = new JSObject(); r.put("ok", f.exists() && f.length() > 0); call.resolve(r);
    }
    @PluginMethod
    public void descargar(PluginCall call) {
        String url = call.getString("url"), v = call.getString("version");
        if (url == null || v == null) { call.reject("faltan datos"); return; }
        if (!hostOk(url)) { call.reject("destino no autorizado"); return; }
        new Thread(() -> {
            File fin = apkDe(v), tmp = new File(fin.getPath() + ".part");
            try {
                File[] viejos = getContext().getCacheDir().listFiles();
                if (viejos != null) for (File x : viejos) { String n = x.getName(); if (n.startsWith("Bettarea-") && (n.endsWith(".apk") || n.endsWith(".part"))) x.delete(); }
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setInstanceFollowRedirects(false);
                for (int i = 0; i < 5; i++) { int code = c.getResponseCode(); if (code / 100 != 3) break; String sig = c.getHeaderField("Location"); if (sig == null || !hostOk(sig)) throw new Exception("redirección no autorizada"); c = (HttpURLConnection) new URL(sig).openConnection(); c.setInstanceFollowRedirects(false); }
                if (c.getResponseCode() / 100 != 2) throw new Exception("HTTP " + c.getResponseCode());
                long total = c.getContentLengthLong(), hecho = 0; int ultimo = -1;
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                    byte[] b = new byte[65536]; int n;
                    while ((n = in.read(b)) > 0) {
                        out.write(b, 0, n); hecho += n;
                        int pct = total > 0 ? (int) (hecho * 100 / total) : -1;
                        if (pct != ultimo) { ultimo = pct; JSObject pr = new JSObject(); pr.put("pct", pct); pr.put("bytes", hecho); notifyListeners("progreso", pr); }
                    }
                }
                if (total > 0 && hecho != total) throw new Exception("descarga incompleta");
                if (!tmp.renameTo(fin)) throw new Exception("no se pudo guardar");
                JSObject r = new JSObject(); r.put("ok", true); call.resolve(r);
            } catch (Exception e) { tmp.delete(); call.reject("descarga: " + e.getMessage()); }
        }).start();
    }
    @PluginMethod
    public void abrir(PluginCall call) {
        File apk = apkDe(call.getString("version"));
        if (!apk.exists() || apk.length() == 0) { JSObject r = new JSObject(); r.put("falta", true); call.resolve(r); return; }
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            Intent ajustes = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
            ajustes.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(ajustes);
            JSObject r = new JSObject(); r.put("permiso", false); call.resolve(r); return;
        }
        Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
        Intent i = new Intent(Intent.ACTION_VIEW);
        i.setDataAndType(uri, "application/vnd.android.package-archive");
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        JSObject r = new JSObject(); r.put("permiso", true); call.resolve(r);
    }
}
`);
// Copias de seguridad en Google Drive: el usuario elige una vez el archivo con el selector de Android y la app lo actualiza sola.
// Lo sube la propia app de Drive; Bettarea no usa contraseñas ni cuentas de Google.
fs.writeFileSync(path.join(path.dirname(act), 'CopiaDrivePlugin.java'), paquete + `

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "CopiaDrive")
public class CopiaDrivePlugin extends Plugin {
    private static final String DRIVE = "com.google.android.apps.docs";
    private static final int LEER_ESCRIBIR = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
    private final ExecutorService hilo = Executors.newSingleThreadExecutor();

    private SharedPreferences prefs() { return getContext().getSharedPreferences("bettarea_drive", 0); }
    private ContentResolver cr() { return getContext().getContentResolver(); }
    private static boolean esDrive(Uri u) { return u != null && u.getAuthority() != null && u.getAuthority().startsWith(DRIVE); }
    // Archivo elegido, solo si Android sigue dejando escribir en él
    private Uri guardado() {
        String t = prefs().getString("uri", null);
        if (t == null) return null;
        Uri u = Uri.parse(t);
        for (UriPermission p : cr().getPersistedUriPermissions()) if (p.getUri().equals(u) && p.isWritePermission()) return u;
        return null;
    }
    private void soltar() {
        Uri u = guardado();
        if (u != null) { try { cr().releasePersistableUriPermission(u, LEER_ESCRIBIR); } catch (Exception e) { /* ya no lo teníamos */ } }
        prefs().edit().clear().apply();
    }
    private String nombre(Uri u) {
        try (Cursor c = cr().query(u, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception e) { /* sin conexión: se usa el último nombre */ }
        return null;
    }
    private boolean instalado() {
        try { getContext().getPackageManager().getPackageInfo(DRIVE, 0); return true; } catch (Exception e) { return false; }
    }
    private JSObject estadoObj() {
        Uri u = guardado();
        JSObject r = new JSObject();
        r.put("instalado", instalado());
        r.put("on", u != null);
        r.put("nombre", prefs().getString("nombre", ""));
        return r;
    }
    @PluginMethod
    public void estado(PluginCall call) { call.resolve(estadoObj()); }

    @PluginMethod
    public void conectar(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        i.setType("application/json");
        i.putExtra(Intent.EXTRA_TITLE, call.getString("nombre", "Bettarea-copia-de-seguridad.json"));
        i.addFlags(LEER_ESCRIBIR | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
        try { startActivityForResult(call, i, "elegido"); } catch (Exception e) { call.reject("no se pudo abrir el selector de archivos"); }
    }
    @ActivityCallback
    private void elegido(PluginCall call, ActivityResult res) {
        JSObject r = new JSObject();
        Intent d = res.getData();
        Uri u = d == null ? null : d.getData();
        if (res.getResultCode() != Activity.RESULT_OK || u == null) { r.put("cancelado", true); if (call != null) call.resolve(r); return; }
        if (!esDrive(u)) {   // ha elegido otra carpeta que no es de Drive: no se deja el archivo vacío
            hilo.execute(() -> { try { DocumentsContract.deleteDocument(cr(), u); } catch (Exception e) { /* da igual */ } });
            r.put("otro", true); if (call != null) call.resolve(r); return;
        }
        try {
            cr().takePersistableUriPermission(u, LEER_ESCRIBIR);
        } catch (Exception e) { if (call != null) call.reject("Drive no ha dado permiso para actualizar el archivo"); return; }
        Uri viejo = guardado();
        if (viejo != null && !viejo.equals(u)) { try { cr().releasePersistableUriPermission(viejo, LEER_ESCRIBIR); } catch (Exception e) { /* da igual */ } }
        hilo.execute(() -> {
            String n = nombre(u);
            prefs().edit().putString("uri", u.toString()).putString("nombre", n == null ? "Bettarea-copia-de-seguridad.json" : n).commit();
            if (call != null) call.resolve(estadoObj());
        });
    }
    @PluginMethod
    public void desconectar(PluginCall call) { soltar(); call.resolve(estadoObj()); }

    private OutputStream abrirParaEscribir(Uri u) throws Exception {
        Exception ult = null;
        for (String m : new String[] { "wt", "rwt" }) {
            try { OutputStream o = cr().openOutputStream(u, m); if (o != null) return o; } catch (Exception e) { ult = e; }
        }
        throw ult != null ? ult : new Exception("Drive no responde");
    }
    // Copia un archivo de la app (caché o Documentos/Bettarea/Copias) encima del de Drive
    @PluginMethod
    public void guardar(PluginCall call) {
        String ruta = call.getString("ruta");
        if (ruta == null) { call.reject("sin archivo"); return; }
        hilo.execute(() -> {
            try {
                Uri u = guardado();
                if (u == null) { call.reject("sin conectar", "SIN_CONECTAR"); return; }
                String camino = Uri.parse(ruta).getPath();
                File f = new File(camino == null ? "" : camino).getCanonicalFile();
                String cache = getContext().getCacheDir().getCanonicalPath() + "/";
                if (!f.getPath().startsWith(cache) && !f.getPath().contains("/Bettarea/Copias/")) { call.reject("archivo no autorizado"); return; }
                if (!f.isFile() || f.length() == 0) { call.reject("la copia está vacía"); return; }
                long n = 0;
                try (InputStream in = new FileInputStream(f); OutputStream out = abrirParaEscribir(u)) {
                    byte[] b = new byte[65536]; int k;
                    while ((k = in.read(b)) > 0) { out.write(b, 0, k); n += k; }
                    out.flush();
                }
                // Se vuelve a leer para saber que ha quedado entera
                long leido = -1;
                try (InputStream in = cr().openInputStream(u)) {
                    if (in != null) { byte[] b = new byte[65536]; int k; leido = 0; while ((k = in.read(b)) > 0) leido += k; }
                } catch (Exception e) { leido = -1; }
                JSObject r = new JSObject(); r.put("bytes", n); r.put("comprobado", leido == n); call.resolve(r);
            } catch (Exception e) { call.reject("Drive: " + e.getMessage()); }
        });
    }
    // Trae la copia de Drive a la caché de la app para poder restaurarla
    @PluginMethod
    public void leer(PluginCall call) {
        hilo.execute(() -> {
            File f = new File(getContext().getCacheDir(), "Bettarea-drive-leer.json");
            try {
                Uri u = guardado();
                if (u == null) { call.reject("sin conectar", "SIN_CONECTAR"); return; }
                try (InputStream in = cr().openInputStream(u); OutputStream out = new FileOutputStream(f)) {
                    if (in == null) throw new Exception("no responde");
                    byte[] b = new byte[65536]; int k;
                    while ((k = in.read(b)) > 0) out.write(b, 0, k);
                }
                JSObject r = new JSObject(); r.put("archivo", f.getName()); r.put("bytes", f.length()); call.resolve(r);
            } catch (Exception e) { f.delete(); call.reject("Drive: " + e.getMessage()); }
        });
    }
}
`);
// Impresora Bluetooth clásica (0.9.139): el complemento solo controlaba algunos errores al conectar y con el Bluetooth apagado
// (o sin permiso) Android cerraba la app entera. Se corrige en node_modules, antes de «cap sync», que es quien lo copia al proyecto.
const bts = path.join(__dirname, '..', 'node_modules', 'cordova-plugin-bluetooth-serial', 'src', 'android', 'com', 'megster', 'cordova', 'BluetoothSerialService.java');
if (!fs.existsSync(bts)) { console.error('No se encuentra BluetoothSerialService.java'); process.exit(1); }
let bt = fs.readFileSync(bts, 'utf8');
if (!bt.includes('BettareaConexion')) {
  const cambia = (de, a) => { if (bt.split(de).length !== 2) { console.error('El complemento de Bluetooth ha cambiado: ' + de); process.exit(1); } bt = bt.replace(de, () => a); };
  bt = bt.replace(/catch \(IOException (\w+)\)/g, 'catch (Exception $1)');
  cambia('Log.i(TAG, "BEGIN mConnectThread SocketType:" + mSocketType);',
    'try { conectar(); } catch (Throwable t) { Log.e(TAG, "BettareaConexion", t); connectionFailed(); }\n        }\n\n        private void conectar() {\n            Log.i(TAG, "BEGIN mConnectThread SocketType:" + mSocketType);');
  fs.writeFileSync(bts, bt);
}
console.log('Complemento de Bluetooth protegido');
console.log('Pantalla encendida, pantalla completa e instalador configurados');

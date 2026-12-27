package it.kairos.finish;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.net.Uri;
import android.content.Intent;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import org.json.JSONObject;
import org.json.JSONArray;
import java.io.InputStream;
import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends Activity {
  private WebView web;
  private static final int PICK_CSV = 10;
  private static final int SAVE_CSV = 11;
  private ValueCallback<Uri[]> chooserCallback;
  private String pendingCsv;
  private final ExecutorService io = Executors.newSingleThreadExecutor();
  // Independent from the local Wi-Fi timing executor; never bind the process to Internet.
  private final ExecutorService cloudIo = Executors.newSingleThreadExecutor();
  private final AtomicBoolean cloudBusy = new AtomicBoolean(false);
  private static final String CLOUD_URL = "https://scjjjawgzmftsyetthip.supabase.co";
  private static final String CLOUD_PUBLIC_KEY = "sb_publishable_yBhAeCtKVXmHC6f2R8v6ag_mYFv5Wau";
  private String cloudToken = null;
  private final AtomicBoolean fetching = new AtomicBoolean(false);

  @Override public void onCreate(Bundle state) {
    super.onCreate(state);
    web = new WebView(this);
    web.getSettings().setJavaScriptEnabled(true);
    web.getSettings().setDomStorageEnabled(true);
    web.getSettings().setAllowFileAccess(true);
    web.getSettings().setAllowFileAccessFromFileURLs(false);
    web.getSettings().setAllowUniversalAccessFromFileURLs(false);
    web.getSettings().setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    web.addJavascriptInterface(new HeltecBridge(), "AndroidHeltec");
    web.addJavascriptInterface(new CloudBridge(), "AndroidCloud");
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
        return !url.startsWith("file:///android_asset/");
      }
      @Override public boolean shouldOverrideUrlLoading(WebView view, android.webkit.WebResourceRequest req) {
        return !req.getUrl().toString().startsWith("file:///android_asset/");
      }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
        if (chooserCallback != null) chooserCallback.onReceiveValue(null);
        chooserCallback = callback;
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
        intent.setType("*/*");
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        startActivityForResult(Intent.createChooser(intent, "Importa concorrenti CSV"), PICK_CSV);
        return true;
      }
    });
    setContentView(web);
    web.loadUrl("file:///android_asset/index.html");
  }

  private void sendJs(String function, String arg) {
    runOnUiThread(() -> {
      if(web != null) web.evaluateJavascript("window." + function + "(" + JSONObject.quote(arg) + ")", null);
    });
  }

  private static class CloudHttpError extends IOException {
    final int status;
    CloudHttpError(int status,String message){super(message);this.status=status;}
  }
  private String cloudHttp(String path, JSONObject body, boolean authenticated) throws Exception {
    if(authenticated && cloudToken==null) throw new CloudHttpError(401,"Accedi nuovamente al Cloud.");
    URL url=new URL(CLOUD_URL+path);
    ConnectivityManager cm=(ConnectivityManager)getSystemService(CONNECTIVITY_SERVICE);
    Network internet=null;
    if(cm!=null){
      Network active=cm.getActiveNetwork();
      NetworkCapabilities caps=active==null?null:cm.getNetworkCapabilities(active);
      if(caps!=null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) internet=active;
      if(internet==null)for(Network net:cm.getAllNetworks()){
        NetworkCapabilities cap=cm.getNetworkCapabilities(net);
        if(cap!=null && cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) && cap.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)){internet=net;break;}
      }
    }
    if(internet==null)throw new IOException("Internet non disponibile. Dati locali conservati.");
    HttpURLConnection con=(HttpURLConnection)internet.openConnection(url);
    try{
      con.setInstanceFollowRedirects(false);
      con.setConnectTimeout(12000);con.setReadTimeout(30000);con.setUseCaches(false);
      con.setRequestProperty("apikey",CLOUD_PUBLIC_KEY);
      con.setRequestProperty("Accept","application/json");
      if(authenticated)con.setRequestProperty("Authorization","Bearer "+cloudToken);
      if(body!=null){
        con.setRequestMethod("POST");con.setDoOutput(true);con.setRequestProperty("Content-Type","application/json");
        byte[] bytes=body.toString().getBytes(StandardCharsets.UTF_8);
        if(bytes.length>2000000)throw new IOException("Pacchetto troppo grande.");
        try(OutputStream out=con.getOutputStream()){out.write(bytes);}
      }
      int status=con.getResponseCode();
      StringBuilder result=new StringBuilder();
      InputStream in=status>=200&&status<300?con.getInputStream():con.getErrorStream();
      if(in!=null)try(BufferedReader reader=new BufferedReader(new InputStreamReader(in,StandardCharsets.UTF_8))){
        for(String line;(line=reader.readLine())!=null;){result.append(line);if(result.length()>2000000)throw new IOException("Risposta Cloud troppo grande.");}
      }
      if(status<200||status>=300){
        if(status==401)cloudToken=null;
        String message="Cloud HTTP "+status;
        if(!authenticated)message="Accesso Cloud non riuscito (HTTP "+status+").";
        else try{String m=new JSONObject(result.toString()).optString("message","");if(!m.isEmpty()&&m.length()<250)message=m;}catch(Exception ignored){}
        throw new CloudHttpError(status,message);
      }
      return result.toString();
    }finally{con.disconnect();}
  }
  private boolean uuid(String value){return value!=null&&value.matches("[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}");}
  private void cloudReply(String action,int status,String message,Object data){
    try{JSONObject r=new JSONObject();r.put("action",action);r.put("status",status);r.put("message",message);r.put("data",data==null?JSONObject.NULL:data);sendJs("KAIROS_CLOUD_RESPONSE",r.toString());}catch(Exception ignored){}
  }
  public class CloudBridge {
    @JavascriptInterface public void request(String action,String input){
      if(!action.equals("login")&&!action.equals("groups")&&!action.equals("athletes")&&!action.equals("publish")&&!action.equals("logout"))return;
      if(!cloudBusy.compareAndSet(false,true)){cloudReply(action,0,"Operazione Cloud già in corso.",null);return;}
      cloudIo.submit(()->{
        try{
          if(input.length()>2000000)throw new IOException("Pacchetto troppo grande.");
          JSONObject body=new JSONObject(input);
          Object data=JSONObject.NULL;
          if(action.equals("login")){
            cloudToken=null;
            JSONObject credentials=new JSONObject();credentials.put("email",body.getString("email"));credentials.put("password",body.getString("password"));
            JSONObject auth=new JSONObject(cloudHttp("/auth/v1/token?grant_type=password",credentials,false));
            cloudToken=auth.getString("access_token");
          }else if(action.equals("logout")){
            cloudToken=null;
          }else if(action.equals("groups")){
            JSONArray visible=new JSONArray(cloudHttp("/rest/v1/kairos_groups?select=id,name,organization_id&order=name&limit=1000",null,true));
            if(visible.length()>=1000)throw new IOException("Troppi gruppi: restringere l’accesso prima di continuare.");
            data=visible;
          }else if(action.equals("athletes")){
            String group=body.getString("group");if(!uuid(group))throw new IOException("Gruppo non valido.");
            JSONObject check=new JSONObject();check.put("p_group",group);
            if(!cloudHttp("/rest/v1/rpc/kairos_is_group_staff",check,true).trim().equals("true"))throw new CloudHttpError(403,"Solo gli allenatori assegnati e gli amministratori possono pubblicare.");
            JSONArray memberships=new JSONArray(cloudHttp("/rest/v1/kairos_group_athletes?select=athlete_id,kairos_athletes!kairos_group_athletes_organization_id_athlete_id_fkey(id,display_name,category,active)&group_id=eq."+group+"&limit=1000",null,true));
            if(memberships.length()>=1000)throw new IOException("Troppi atleti: elenco incompleto.");
            JSONArray athletes=new JSONArray();
            for(int i=0;i<memberships.length();i++){JSONObject athlete=memberships.getJSONObject(i).optJSONObject("kairos_athletes");if(athlete!=null)athletes.put(athlete);}
            data=athletes;
          }else{
            // The existing server RPC checks staff membership, license, athlete ownership,
            // atomic insert, immutable publication and idempotent retry.
            if(!uuid(body.getString("p_group")))throw new IOException("Gruppo non valido.");
            data=new JSONArray(cloudHttp("/rest/v1/rpc/kairos_publish_training",body,true));
          }
          cloudReply(action,200,"",data);
        }catch(CloudHttpError e){cloudReply(action,e.status,e.getMessage(),null);}
        catch(Exception e){cloudReply(action,0,"Connessione o risposta Cloud non disponibile. Nessun dato locale eliminato; se era un invio, riprovare lo stesso pacchetto.",null);}
        finally{cloudBusy.set(false);}
      });
    }
  }

  public class HeltecBridge {
    // Read the installed package version, independent of Wi-Fi and the Heltec.
    @JavascriptInterface public String getInstalledAppVersion() {
      try {
        String version = getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        return version == null ? "" : version;
      } catch (Exception e) {
        return "";
      }
    }
    @JavascriptInterface public void requestTempo() {
      if (!fetching.compareAndSet(false, true)) return;
      io.submit(() -> {
        HttpURLConnection con = null;
        try {
          URL url = new URL("http://192.168.4.1/api/tempo");
          ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
          Network wifi = null;
          if(cm != null) for(Network net : cm.getAllNetworks()) {
            NetworkCapabilities cap = cm.getNetworkCapabilities(net);
            if(cap != null && cap.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) { wifi=net; break; }
          }
          con = (HttpURLConnection) (wifi == null ? url.openConnection() : wifi.openConnection(url));
          con.setConnectTimeout(1400);
          con.setReadTimeout(1400);
          con.setUseCaches(false);
          if(con.getResponseCode() != 200) throw new Exception("HTTP " + con.getResponseCode());
          StringBuilder content = new StringBuilder();
          try(BufferedReader reader=new BufferedReader(new InputStreamReader(con.getInputStream(),StandardCharsets.UTF_8))) {
            for(String line; (line=reader.readLine()) != null;) {
              content.append(line);
              if(content.length()>512) throw new Exception("Risposta eccessiva");
            }
          }
          JSONObject json = new JSONObject(content.toString());
          if(!json.has("state") || !json.has("us")) throw new Exception("Formato inatteso");
          sendJs("KAIROS_HELTEC_ONDATA",content.toString());
        } catch(Exception e) {
          sendJs("KAIROS_HELTEC_ONERROR","Nessuna risposta dalla Heltec FINISH");
        } finally {
          if(con != null) con.disconnect();
          fetching.set(false);
        }
      });
    }
    @JavascriptInterface public void requestControl(String endpoint, String body) {
      if (!endpoint.equals("lookup") && !endpoint.equals("training") && !endpoint.equals("training/permit") && !endpoint.equals("classifica") && !endpoint.equals("resolve") && !endpoint.equals("receipt") && !endpoint.equals("verification") && !endpoint.equals("diagnostics")) return;
      io.submit(() -> {
        HttpURLConnection con = null;
        try {
          URL url = new URL("http://192.168.4.1/api/" + endpoint);
          ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
          Network wifi = null;
          if(cm != null) for(Network net : cm.getAllNetworks()) {
            NetworkCapabilities cap = cm.getNetworkCapabilities(net);
            if(cap != null && cap.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) { wifi=net; break; }
          }
          if(wifi==null) throw new Exception("Wi-Fi assente");
          con=(HttpURLConnection)wifi.openConnection(url);
          con.setConnectTimeout(1400); con.setReadTimeout(1400); con.setUseCaches(false);
          if(!body.isEmpty()){
            con.setRequestMethod("POST"); con.setDoOutput(true);
            con.setRequestProperty("Content-Type","application/x-www-form-urlencoded");
            try(OutputStream out=con.getOutputStream()){out.write(body.getBytes(StandardCharsets.UTF_8));}
          }
          int status=con.getResponseCode();
          StringBuilder data=new StringBuilder();
          if(status==200) try(BufferedReader reader=new BufferedReader(new InputStreamReader(con.getInputStream(),StandardCharsets.UTF_8))){
            for(String line;(line=reader.readLine())!=null;){data.append(line);if(data.length()>40000)throw new Exception("Risposta eccessiva");}
          }
          JSONObject result=new JSONObject();result.put("endpoint",endpoint);result.put("post",!body.isEmpty());result.put("status",status);result.put("data",data.toString());
          sendJs("KAIROS_CONTROL",result.toString());
        }catch(Exception e){
          try{JSONObject result=new JSONObject();result.put("endpoint",endpoint);result.put("post",!body.isEmpty());result.put("status",0);sendJs("KAIROS_CONTROL",result.toString());}catch(Exception ignored){}
        }finally{if(con!=null)con.disconnect();}
      });
    }
    @JavascriptInterface public void exportCsv(String filename,String content) {
      runOnUiThread(() -> {
        pendingCsv=content;
        Intent intent=new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("text/csv");
        intent.putExtra(Intent.EXTRA_TITLE,filename.replaceAll("[^a-zA-Z0-9._-]","_"));
        startActivityForResult(intent,SAVE_CSV);
      });
    }
  }

  @Override protected void onActivityResult(int requestCode,int resultCode,Intent data) {
    super.onActivityResult(requestCode,resultCode,data);
    if(requestCode==PICK_CSV && chooserCallback!=null) {
      chooserCallback.onReceiveValue(resultCode==RESULT_OK && data!=null && data.getData()!=null ? new Uri[]{data.getData()} : null);
      chooserCallback=null;
    }
    if(requestCode==SAVE_CSV && resultCode==RESULT_OK && data!=null && data.getData()!=null && pendingCsv!=null) {
      try(OutputStream out=getContentResolver().openOutputStream(data.getData())) {
        if(out!=null) out.write(pendingCsv.getBytes(StandardCharsets.UTF_8));
      } catch(Exception ignored) {}
      pendingCsv=null;
    }
  }
  @Override public void onBackPressed() {
    if(web!=null && web.canGoBack()) web.goBack(); else super.onBackPressed();
  }
  @Override protected void onDestroy() {
    io.shutdownNow();
    cloudIo.shutdownNow();
    if(web!=null) web.destroy();
    super.onDestroy();
  }
}

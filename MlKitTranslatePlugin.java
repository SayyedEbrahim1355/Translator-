package com.example.translator;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.nl.translate.TranslateLanguage;
import com.google.mlkit.nl.translate.TranslateRemoteModel;
import com.google.mlkit.nl.translate.Translation;
import com.google.mlkit.nl.translate.Translator;
import com.google.mlkit.nl.translate.TranslatorOptions;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * پلاگین ترجمه آفلاین با Google ML Kit.
 * متدها: translate({text, from, to}) ، downloadModels({langs}) ، getDownloadedModels()
 * کدهای زبان: fa, ar, en
 */
@CapacitorPlugin(name = "MlKitTranslate")
public class MlKitTranslatePlugin extends Plugin {

    private final Map<String, Translator> cache = new HashMap<>();

    private String code(String l) {
        if ("fa".equals(l)) return TranslateLanguage.PERSIAN;
        if ("ar".equals(l)) return TranslateLanguage.ARABIC;
        return TranslateLanguage.ENGLISH;
    }

    private synchronized Translator get(String from, String to) {
        String key = from + ">" + to;
        Translator t = cache.get(key);
        if (t == null) {
            TranslatorOptions opts = new TranslatorOptions.Builder()
                    .setSourceLanguage(code(from))
                    .setTargetLanguage(code(to))
                    .build();
            t = Translation.getClient(opts);
            cache.put(key, t);
        }
        return t;
    }

    @PluginMethod
    public void translate(final PluginCall call) {
        final String text = call.getString("text");
        final String from = call.getString("from");
        final String to = call.getString("to");
        if (text == null || from == null || to == null) {
            call.reject("پارامترهای text, from, to لازم است.");
            return;
        }
        final Translator t = get(from, to);
        // اگر مدل از قبل دانلود شده باشد، بدون اینترنت و فوری اجرا می‌شود
        t.downloadModelIfNeeded(new DownloadConditions.Builder().build())
                .addOnSuccessListener(v ->
                        t.translate(text)
                                .addOnSuccessListener(r -> {
                                    JSObject o = new JSObject();
                                    o.put("text", r);
                                    call.resolve(o);
                                })
                                .addOnFailureListener(e -> call.reject("TRANSLATE_FAILED: " + e.getMessage())))
                .addOnFailureListener(e ->
                        call.reject("MODEL_MISSING: مدل ترجمه دانلود نشده و اینترنت در دسترس نیست."));
    }

    @PluginMethod
    public void downloadModels(final PluginCall call) {
        JSArray arr = call.getArray("langs");
        if (arr == null) {
            call.reject("پارامتر langs لازم است.");
            return;
        }
        List<Task<Void>> tasks = new ArrayList<>();
        RemoteModelManager mgr = RemoteModelManager.getInstance();
        DownloadConditions cond = new DownloadConditions.Builder().build();
        try {
            for (int i = 0; i < arr.length(); i++) {
                TranslateRemoteModel m = new TranslateRemoteModel.Builder(code(arr.getString(i))).build();
                tasks.add(mgr.download(m, cond));
            }
        } catch (Exception e) {
            call.reject(e.getMessage());
            return;
        }
        Tasks.whenAllSuccess(tasks)
                .addOnSuccessListener(r -> call.resolve())
                .addOnFailureListener(e -> call.reject("DOWNLOAD_FAILED: " + e.getMessage()));
    }

    @PluginMethod
    public void getDownloadedModels(final PluginCall call) {
        RemoteModelManager.getInstance()
                .getDownloadedModels(TranslateRemoteModel.class)
                .addOnSuccessListener(models -> {
                    JSArray out = new JSArray();
                    for (TranslateRemoteModel m : models) out.put(m.getLanguage());
                    JSObject o = new JSObject();
                    o.put("langs", out);
                    call.resolve(o);
                })
                .addOnFailureListener(e -> call.reject(e.getMessage()));
    }
}

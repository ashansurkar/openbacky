package app.openbacky.android;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.database.sqlite.SQLiteDatabase;
import android.os.Bundle;
import android.util.Log;
import java.lang.reflect.Method;
import java.util.Set;

/** Platform-only runner avoids sharing optimised Kotlin/AndroidX APIs with the test APK. */
public class ReleaseRuntimeTest extends Instrumentation {
    private int current;
    private int failures;

    @Override public void onCreate(Bundle arguments) { super.onCreate(arguments); start(); }

    @Override public void onStart() {
        test("capacitorPluginMethodsSurvive", this::plugins);
        test("persistedWorkerConstructorsSurvive", this::workers);
        test("releaseLaunchCreatesRoomDatabase", this::launchAndQuery);
        Bundle result = new Bundle();
        result.putString("stream", failures == 0 ? "\nOK (3 tests)\n" : "\nFAILURES: " + failures + "\n");
        finish(failures == 0 ? Activity.RESULT_OK : Activity.RESULT_CANCELED, result);
    }

    private void test(String name, Check check) {
        Bundle status = new Bundle();
        status.putString("class", getClass().getName());
        status.putString("test", name);
        status.putInt("numtests", 3);
        status.putInt("current", ++current);
        sendStatus(1, status);
        try {
            require((getTargetContext().getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) == 0, "Expected minified release APK");
            check.run();
            sendStatus(0, status);
        } catch (Throwable error) {
            failures++;
            status.putString("stack", Log.getStackTraceString(error));
            sendStatus(-2, status);
        }
    }

    private Class<?> targetClass(String name) throws ClassNotFoundException {
        return getTargetContext().getClassLoader().loadClass(name);
    }

    private void plugins() throws Exception {
        plugin("app.openbacky.android.AppLockPlugin", Set.of("getStatus", "setEnabled"));
        plugin("app.openbacky.plugin.NativeSyncPlugin", Set.of("listDeviceMedia", "prepareDevicePhoto", "checkDeviceBackups", "completeEnrollment", "signOut"));
        plugin("app.openbacky.plugin.SharedImportPlugin", Set.of("getPending", "upload", "cancel"));
    }

    private void plugin(String name, Set<String> methods) throws Exception {
        Class<?> plugin = targetClass(name);
        require(plugin.getAnnotations().length > 0, "Missing plugin annotation: " + name);
        require(plugin.getConstructor() != null, "Missing plugin constructor: " + name);
        for (String expected : methods) {
            boolean found = false;
            for (Method method : plugin.getDeclaredMethods()) {
                if (method.getName().equals(expected) && method.getAnnotations().length > 0) found = true;
            }
            require(found, "Missing annotated plugin method: " + name + "." + expected);
        }
    }

    private void workers() throws Exception {
        Class<?> parameters = targetClass("androidx.work.WorkerParameters");
        for (String name : Set.of(
            "app.openbacky.sync.scheduler.ScanWorker",
            "app.openbacky.sync.scheduler.TransferWorker",
            "app.openbacky.sync.scheduler.PickedTransferWorker",
            "app.openbacky.sync.media.DeviceCleanupWorker",
            "app.openbacky.sync.media.BackupMatchWorker",
            "app.openbacky.sync.media.BackupMatchRefreshWorker"
        )) require(targetClass(name).getConstructor(Context.class, parameters) != null, "Missing worker constructor: " + name);
    }

    private void launchAndQuery() throws Exception {
        Intent intent = new Intent().setClassName(getTargetContext(), "app.openbacky.android.MainActivity")
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        Activity activity = startActivitySync(intent);
        try {
            waitForIdleSync();
            require(!activity.isFinishing(), "Release activity failed to launch");
            // NativeSync.load creates the production Room database through its generated implementation.
            var path = getTargetContext().getDatabasePath("openbacky-sync.db");
            for (int attempt = 0; attempt < 100 && !path.exists(); attempt++) Thread.sleep(100);
            require(path.exists(), "Native plugin did not open its Room database");
            try (SQLiteDatabase database = SQLiteDatabase.openDatabase(path.getPath(), null, SQLiteDatabase.OPEN_READONLY);
                 var cursor = database.rawQuery("SELECT name FROM sqlite_master WHERE type='table'", null)) {
                require(cursor.getCount() > 1, "Room schema was not created");
            }
            require(getTargetContext().getResources().getIdentifier("ic_notification", "drawable", getTargetContext().getPackageName()) != 0,
                "Missing notification drawable");
        } finally {
            runOnMainSync(activity::finish);
        }
    }

    private static void require(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }

    private interface Check { void run() throws Exception; }
}

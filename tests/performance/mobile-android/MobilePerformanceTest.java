package vn.campus.lostfound;

import android.app.Instrumentation;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.SystemClock;
import android.provider.MediaStore;

import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.Configurator;
import androidx.test.uiautomator.StaleObjectException;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;

import org.junit.Test;

import java.io.OutputStream;
import java.util.Objects;
import java.util.Random;
import java.util.function.Supplier;
import java.util.regex.Pattern;

public class MobilePerformanceTest {
    private static final long FIND_TIMEOUT_MS = 20_000;
    private static final long SAMPLE_TIMEOUT_MS = 30_000;
    private static final String PACKAGE = "vn.campus.lostfound";
    private final Instrumentation instrumentation = InstrumentationRegistry.getInstrumentation();
    private final UiDevice device = UiDevice.getInstance(instrumentation);

    @Test
    public void measureMobileJourneys() throws Exception {
        Bundle args = InstrumentationRegistry.getArguments();
        int repeats = Integer.parseInt(Objects.requireNonNull(args.getString("samples")));
        if (repeats < 1 || repeats > 100) throw new AssertionError("Invalid sample count");
        Configurator.getInstance().setWaitForIdleTimeout(0);
        device.setCompressedLayoutHierarchy(false);
        Context context = instrumentation.getTargetContext();
        Uri photo = insertPhoto(context);
        try {
            Intent launch = Objects.requireNonNull(context.getPackageManager().getLaunchIntentForPackage(PACKAGE));
            launchApp(context, launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            String email = Objects.requireNonNull(args.getString("email"));
            String password = Objects.requireNonNull(args.getString("password"));
            login(email, password);

            for (int index = 0; index <= repeats; index++) {
                profileSample("uc04-name", "Android Alpha " + index, false, index);
                profileSample("uc04-photo", null, true, index);
                profileSample("uc04-name-photo", "Android Beta " + index, true, index);
                postsSample(index);
            }
        } finally {
            context.getContentResolver().delete(photo, null, null);
        }
    }

    private void launchApp(Context context, Intent launch) {
        long deadline = SystemClock.elapsedRealtime() + FIND_TIMEOUT_MS * 2;
        long lastLaunch = 0;
        do {
            if (label("Hồ sơ") != null) return;
            UiObject2 title = device.findObject(By.res("android:id/alertTitle"));
            if (title != null && title.getText() != null
                && title.getText().matches("(?:Pixel Launcher|Launcher3|Launcher) isn.t responding")) {
                UiObject2 close = device.findObject(By.res("android:id/aerr_close"));
                if (close != null) close.click();
            }
            if (SystemClock.elapsedRealtime() - lastLaunch >= 5_000) {
                context.startActivity(launch);
                lastLaunch = SystemClock.elapsedRealtime();
            }
            SystemClock.sleep(100);
        } while (SystemClock.elapsedRealtime() < deadline);
        throw new AssertionError("Unable to launch the Mobile app on the emulator");
    }

    private void login(String email, String password) {
        tap("Hồ sơ");
        await("email input", () -> device.findObject(By.desc("Email")), FIND_TIMEOUT_MS).setText(email);
        await("password input", () -> device.findObject(By.desc("Mật khẩu")), FIND_TIMEOUT_MS).setText(password);
        await("login submit", () -> id("mobile-perf-login"), FIND_TIMEOUT_MS).click();
        tap("Hồ sơ");
        await("loaded profile", () -> label("Chỉnh sửa hồ sơ"), FIND_TIMEOUT_MS);
    }

    private void profileSample(String name, String displayName, boolean photo, int index) {
        tap("Chỉnh sửa hồ sơ");
        if (displayName != null) {
            await("display name input", () -> device.findObject(By.desc("Tên hiển thị")), FIND_TIMEOUT_MS)
                .setText(displayName);
        }
        if (photo) selectPhoto();
        UiObject2 save = await("save button", () -> label("Lưu"), FIND_TIMEOUT_MS);
        long start = SystemClock.elapsedRealtimeNanos();
        save.click();
        await("profile save confirmation", () -> label("Đã cập nhật hồ sơ"), SAMPLE_TIMEOUT_MS);
        if (photo) await("new avatar image loaded", () -> id("mobile-perf-avatar-ready"), SAMPLE_TIMEOUT_MS);
        long end = SystemClock.elapsedRealtimeNanos();
        if (displayName != null) await("saved display name", () -> label(displayName), FIND_TIMEOUT_MS);
        sample(name, index, start, end);
    }

    private void selectPhoto() {
        tap("Chọn ảnh");
        long deadline = SystemClock.elapsedRealtime() + FIND_TIMEOUT_MS;
        long lastTap = 0;
        do {
            if (device.hasObject(By.desc("Ảnh đã chọn"))) return;
            if (SystemClock.elapsedRealtime() - lastTap >= 750) {
                UiObject2 item = device.findObject(By.descStartsWith("Photo taken on"));
                if (item != null) {
                    try {
                        item.click();
                    } catch (StaleObjectException ignored) {
                        // The picker can move items as its system banner loads.
                    }
                    lastTap = SystemClock.elapsedRealtime();
                }
            }
            SystemClock.sleep(50);
        } while (SystemClock.elapsedRealtime() < deadline);
        throw new AssertionError("Timed out selecting the fixture in Android Photo Picker");
    }

    private void postsSample(int index) {
        UiObject2 open = await("my posts button", () -> label("Bài viết của tôi"), FIND_TIMEOUT_MS);
        long start = SystemClock.elapsedRealtimeNanos();
        open.click();
        await("rendered first row of a 20-item page", () -> id("mobile-perf-post-page-ready"), SAMPLE_TIMEOUT_MS);
        long end = SystemClock.elapsedRealtimeNanos();
        sample("uc08-first-page", index, start, end);
        tap("Quay lại");
        await("profile after returning from my posts", () -> label("Chỉnh sửa hồ sơ"), FIND_TIMEOUT_MS);
    }

    private void sample(String name, int index, long start, long end) {
        Bundle result = new Bundle();
        result.putString("lf_mobile_perf", name + "," + index + "," + (end - start) / 1_000_000.0);
        instrumentation.sendStatus(2, result);
    }

    private void tap(String text) {
        await(text, () -> label(text), FIND_TIMEOUT_MS).click();
    }

    private UiObject2 label(String text) {
        UiObject2 match = device.findObject(By.text(text));
        return match == null ? device.findObject(By.desc(text)) : match;
    }

    private UiObject2 id(String id) {
        return device.findObject(By.res(Pattern.compile("(?:.+:id/)?" + Pattern.quote(id))));
    }

    private UiObject2 await(String description, Supplier<UiObject2> find, long timeoutMs) {
        long deadline = SystemClock.elapsedRealtime() + timeoutMs;
        do {
            UiObject2 result = find.get();
            if (result != null) return result;
            SystemClock.sleep(25);
        } while (SystemClock.elapsedRealtime() < deadline);
        throw new AssertionError("Timed out waiting for " + description);
    }

    private Uri insertPhoto(Context context) throws Exception {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Images.Media.DISPLAY_NAME, "LostFoundPerformance.jpg");
        values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
        values.put(MediaStore.Images.Media.RELATIVE_PATH, "Pictures/LostFoundPerformance");
        values.put(MediaStore.Images.Media.IS_PENDING, 1);
        Uri uri = Objects.requireNonNull(context.getContentResolver().insert(
            MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values));
        try {
            Bitmap bitmap = Bitmap.createBitmap(1600, 1200, Bitmap.Config.ARGB_8888);
            Random random = new Random(334);
            int[] row = new int[bitmap.getWidth()];
            for (int y = 0; y < bitmap.getHeight(); y++) {
                for (int x = 0; x < row.length; x++) {
                    int noise = random.nextInt(64);
                    row[x] = Color.rgb(35 + x / 12 + noise, 45 + y / 12 + noise, 80 + noise);
                }
                bitmap.setPixels(row, 0, row.length, 0, y, row.length, 1);
            }
            try (OutputStream output = context.getContentResolver().openOutputStream(uri)) {
                if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 88, output)) {
                    throw new AssertionError("Unable to create the benchmark photo");
                }
            } finally {
                bitmap.recycle();
            }
            values.clear();
            values.put(MediaStore.Images.Media.IS_PENDING, 0);
            context.getContentResolver().update(uri, values, null, null);
            return uri;
        } catch (Exception | AssertionError failure) {
            context.getContentResolver().delete(uri, null, null);
            throw failure;
        }
    }
}

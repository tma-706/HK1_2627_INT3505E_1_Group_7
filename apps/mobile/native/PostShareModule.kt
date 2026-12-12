package vn.campus.lostfound.local

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class PostShareModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PostShareModule")

    AsyncFunction("open") { text: String, photoUri: String? ->
      val activity = checkNotNull(appContext.currentActivity)
      val photo = photoUri?.let(Uri::parse)
      require(photo == null ||
        (photo.scheme == "content" && photo.authority == "${activity.packageName}.FileSystemFileProvider"))

      val send = Intent(Intent.ACTION_SEND).apply {
        type = if (photo == null) "text/plain" else "image/webp"
        putExtra(Intent.EXTRA_TEXT, text)
        if (photo != null) {
          putExtra(Intent.EXTRA_STREAM, photo)
          clipData = ClipData.newUri(activity.contentResolver, "Ảnh bài đăng", photo)
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
      }
      activity.startActivity(Intent.createChooser(send, null))
    }.runOnQueue(Queues.MAIN)
  }
}

package vn.campus.lostfound.local

import android.content.ClipData
import android.content.Intent
import androidx.core.content.FileProvider
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID

class PostShareProvider : FileProvider()

class PostShareModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PostShareModule")

    AsyncFunction("open") { shareId: String, photoCount: Int, text: String ->
      val activity = checkNotNull(appContext.currentActivity)
      require(photoCount in 0..5)
      require(UUID.fromString(shareId).toString() == shareId)
      val directory = File(activity.cacheDir, "post-share/$shareId")
      val photos = (1..photoCount).mapTo(ArrayList()) { number ->
        val photo = File(directory, "photo-$number.webp")
        check(photo.isFile)
        FileProvider.getUriForFile(activity, "${activity.packageName}.postshare", photo)
      }

      val send = Intent(if (photos.size > 1) Intent.ACTION_SEND_MULTIPLE else Intent.ACTION_SEND).apply {
        type = if (photos.isEmpty()) "text/plain" else "image/*"
        putExtra(Intent.EXTRA_TEXT, text)
        when (photos.size) {
          0 -> Unit
          1 -> putExtra(Intent.EXTRA_STREAM, photos.first())
          else -> putParcelableArrayListExtra(Intent.EXTRA_STREAM, photos)
        }
        if (photos.isNotEmpty()) {
          clipData = ClipData.newUri(activity.contentResolver, "Ảnh bài đăng", photos.first()).apply {
            photos.drop(1).forEach { addItem(ClipData.Item(it)) }
          }
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
      }
      activity.startActivity(Intent.createChooser(send, null))
    }.runOnQueue(Queues.MAIN)
  }
}

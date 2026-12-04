package vn.campus.lostfound.local

import android.content.ClipData
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.RectF
import android.graphics.Typeface
import android.net.Uri
import android.text.Layout
import android.text.StaticLayout
import android.text.TextPaint
import androidx.core.content.FileProvider
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

class OfflinePostShareModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OfflinePostShareModule")

    AsyncFunction("share") { title: String, details: String, photoPaths: List<String>, asCard: Boolean, promise: Promise ->
      val activity = appContext.currentActivity ?: error("Android activity is unavailable")
      val mediaDirectory = File(activity.filesDir, "offline-media").canonicalFile
      val authority = "${activity.packageName}.FileSystemFileProvider"
      require(photoPaths.size <= 5)
      val directory = File(activity.cacheDir, "public-post-share")
      check(directory.isDirectory || directory.mkdirs())
      val expiry = System.currentTimeMillis() - 24 * 60 * 60 * 1000L
      directory.listFiles()?.filter { it.lastModified() < expiry }?.forEach { it.delete() }
      val photos = photoPaths.map { path ->
        if (demoPhoto.matches(path)) {
          val output = File.createTempFile("anh-mau-", ".jpg", directory)
          activity.assets.open(path.removePrefix("asset:/")).use { input ->
            output.outputStream().use { input.copyTo(it) }
          }
          return@map output
        }
        val uri = Uri.parse(path)
        require(uri.scheme == "file" && uri.authority.isNullOrEmpty())
        File(requireNotNull(uri.path)).canonicalFile.also { file ->
          require(file.parentFile == mediaDirectory && file.extension == "jpg" && file.isFile && file.canRead())
        }
      }
      val files = if (asCard) listOf(renderCard(directory, title, details, photos)) else photos
      val attachments = ArrayList(files.map { FileProvider.getUriForFile(activity, authority, it) })
      val send = Intent(if (attachments.size > 1) Intent.ACTION_SEND_MULTIPLE else Intent.ACTION_SEND).apply {
        type = if (attachments.isEmpty()) "text/plain" else "image/jpeg"
        putExtra(Intent.EXTRA_TEXT, title + "\n" + details)
        if (attachments.isNotEmpty()) {
          if (attachments.size == 1) putExtra(Intent.EXTRA_STREAM, attachments.first())
          else putParcelableArrayListExtra(Intent.EXTRA_STREAM, attachments)
          clipData = ClipData.newUri(activity.contentResolver, title, attachments.first()).apply {
            attachments.drop(1).forEach { addItem(ClipData.Item(it)) }
          }
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
      }
      activity.runOnUiThread {
        try {
          activity.startActivity(Intent.createChooser(send, null))
          promise.resolve(null)
        } catch (error: Exception) {
          promise.reject("ERR_OFFLINE_SHARE", "Không mở được bảng chia sẻ.", error)
        }
      }
    }
  }

  private val demoPhoto = Regex("asset:/demo-posts/[a-z0-9-]+[.]jpg")

  private fun renderCard(directory: File, title: String, details: String, photos: List<File>): File {
    val width = 1080
    val padding = 48
    val heading = textLayout(title, width - padding * 2, 62f, true)
    val body = textLayout(details, width - padding * 2, 42f, false)
    val columns = if (photos.size <= 2) 1 else 2
    val gap = 16
    val cellWidth = (width - padding * 2 - gap * (columns - 1)) / columns
    val cellHeight = if (columns == 1) 720 else cellWidth
    val rows = (photos.size + columns - 1) / columns
    val photoTop = padding + heading.height + gap + body.height + 32
    val height = photoTop + rows * cellHeight + gap * (rows - 1).coerceAtLeast(0) + padding
    val card = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val output = File.createTempFile("bai-bao-nhat-", ".jpg", directory)
    try {
      val canvas = Canvas(card)
      canvas.drawColor(Color.rgb(250, 246, 247))
      canvas.save()
      canvas.translate(padding.toFloat(), padding.toFloat())
      heading.draw(canvas)
      canvas.translate(0f, (heading.height + gap).toFloat())
      body.draw(canvas)
      canvas.restore()

      val paint = android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG)
      photos.forEachIndexed { index, file ->
        val bitmap = BitmapFactory.decodeFile(file.path) ?: error("Cannot read a post photo")
        try {
          val scale = minOf(cellWidth.toFloat() / bitmap.width, cellHeight.toFloat() / bitmap.height)
          val imageWidth = bitmap.width * scale
          val imageHeight = bitmap.height * scale
          val left = padding + index % columns * (cellWidth + gap) + (cellWidth - imageWidth) / 2
          val top = photoTop + index / columns * (cellHeight + gap) + (cellHeight - imageHeight) / 2
          canvas.drawBitmap(bitmap, null, RectF(left, top, left + imageWidth, top + imageHeight), paint)
        } finally {
          bitmap.recycle()
        }
      }
      output.outputStream().use { check(card.compress(Bitmap.CompressFormat.JPEG, 92, it)) }
      return output
    } catch (error: Exception) {
      output.delete()
      throw error
    } finally {
      card.recycle()
    }
  }

  private fun textLayout(text: String, width: Int, size: Float, bold: Boolean): StaticLayout {
    val paint = TextPaint(TextPaint.ANTI_ALIAS_FLAG).apply {
      color = Color.rgb(38, 24, 39)
      textSize = size
      typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
    }
    return StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
      .setAlignment(Layout.Alignment.ALIGN_NORMAL)
      .build()
  }
}

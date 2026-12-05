package vn.campus.lostfound.local

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private const val keyAlias = "lost-found-staging-session"
private const val sessionEntry = "session"
private const val encryption = "AES/GCM/NoPadding"

class StagingSessionModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("StagingSessionModule")

    AsyncFunction("read") {
      preferences().getString(sessionEntry, null)?.let { record ->
        val (iv, ciphertext) = record.split(':', limit = 2)
        val cipher = Cipher.getInstance(encryption)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
        cipher.doFinal(Base64.decode(ciphertext, Base64.NO_WRAP)).toString(Charsets.UTF_8)
      }
    }

    AsyncFunction("write") { payload: String ->
      val cipher = Cipher.getInstance(encryption)
      cipher.init(Cipher.ENCRYPT_MODE, key())
      val iv = Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
      val ciphertext = Base64.encodeToString(cipher.doFinal(payload.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP)
      check(preferences().edit().putString(sessionEntry, "$iv:$ciphertext").commit())
    }

    AsyncFunction("clear") {
      check(preferences().edit().remove(sessionEntry).commit())
    }
  }

  private fun preferences() = checkNotNull(appContext.reactContext)
    .getSharedPreferences(keyAlias, Context.MODE_PRIVATE)

  private fun key(): SecretKey {
    val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (keyStore.getKey(keyAlias, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(keyAlias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .setKeySize(256)
        .build())
    }.generateKey()
  }
}

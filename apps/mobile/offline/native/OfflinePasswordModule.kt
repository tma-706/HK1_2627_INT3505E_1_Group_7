package vn.campus.lostfound.local

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.NoSuchAlgorithmException
import javax.crypto.Mac
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

private const val iterations = 600_000

class OfflinePasswordModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OfflinePasswordModule")

    AsyncFunction("derive") { password: String, saltHex: String ->
      require(saltHex.length == 32)
      val salt = ByteArray(16) { index -> saltHex.substring(index * 2, index * 2 + 2).toInt(16).toByte() }
      val hash = try {
        val factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
        val spec = PBEKeySpec(password.toCharArray(), salt, iterations, 256)
        try {
          factory.generateSecret(spec).encoded
        } finally {
          spec.clearPassword()
        }
      } catch (_: NoSuchAlgorithmException) {
        // Some older Android providers only expose PBKDF2 with SHA-1.
        // For a 32-byte key, PBKDF2-SHA256 uses exactly one block.
        deriveSingleBlock(password, salt)
      }
      hash.joinToString("") { "%02x".format(it) }
    }
  }

  private fun deriveSingleBlock(password: String, salt: ByteArray): ByteArray {
    val bytes = password.toByteArray(Charsets.UTF_8)
    val mac = Mac.getInstance("HmacSHA256")
    try {
      mac.init(SecretKeySpec(bytes, "HmacSHA256"))
      val current = mac.doFinal(salt + byteArrayOf(0, 0, 0, 1))
      val output = current.clone()
      repeat(iterations - 1) {
        mac.update(current)
        mac.doFinal(current, 0)
        for (index in output.indices) {
          output[index] = (output[index].toInt() xor current[index].toInt()).toByte()
        }
      }
      return output
    } finally {
      bytes.fill(0)
    }
  }
}

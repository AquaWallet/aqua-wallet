package io.aquawallet.qrimage

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException

class AquaQrImageModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext) {

    private val executor = Executors.newSingleThreadExecutor()

    override fun getName(): String = NAME

    @ReactMethod
    fun decode(uri: String, promise: Promise) {
        try {
            executor.execute { decodeOnExecutor(Uri.parse(uri), promise) }
        } catch (e: RejectedExecutionException) {
            promise.reject("decode_failed", "Image decoder is shut down", e)
        }
    }

    private fun decodeOnExecutor(uri: Uri, promise: Promise) {
        val scanner = BarcodeScanning.getClient(
            BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
        )
        var bitmap: Bitmap? = null
        try {
            bitmap = decodeBitmap(uri)
            val rotation = rotationDegrees(uri)
            promise.resolve(
                scan(scanner, bitmap, rotation) ?: scanWithQuietZone(scanner, bitmap, rotation)
            )
        } catch (e: Throwable) {
            promise.reject("decode_failed", "Could not read the image", e)
        } finally {
            bitmap?.recycle()
            scanner.close()
        }
    }

    private fun scan(scanner: BarcodeScanner, bitmap: Bitmap, rotation: Int): String? =
        Tasks.await(scanner.process(InputImage.fromBitmap(bitmap, rotation)))
            .firstNotNullOfOrNull { it.rawValue }

    // ML Kit misses QR codes cropped without a quiet zone.
    private fun scanWithQuietZone(scanner: BarcodeScanner, source: Bitmap, rotation: Int): String? {
        val margin = maxOf(source.width, source.height) / QUIET_ZONE_DIVISOR
        val padded = Bitmap.createBitmap(
            source.width + margin * 2,
            source.height + margin * 2,
            Bitmap.Config.ARGB_8888,
        )
        Canvas(padded).apply {
            drawColor(Color.WHITE)
            drawBitmap(source, margin.toFloat(), margin.toFloat(), null)
        }
        return try {
            scan(scanner, padded, rotation)
        } finally {
            padded.recycle()
        }
    }

    // BitmapFactory ignores EXIF orientation.
    private fun rotationDegrees(uri: Uri): Int =
        try {
            reactApplicationContext.contentResolver.openInputStream(uri)
                ?.use { ExifInterface(it).rotationDegrees } ?: 0
        } catch (e: Exception) {
            0
        }

    private fun decodeBitmap(uri: Uri): Bitmap {
        val resolver = reactApplicationContext.contentResolver
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) {
            throw IOException("Unreadable image")
        }

        var sampleSize = 1
        while (maxOf(bounds.outWidth, bounds.outHeight) / sampleSize > MAX_SIDE_PX) {
            sampleSize *= 2
        }
        val options = BitmapFactory.Options().apply { inSampleSize = sampleSize }
        return resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
            ?: throw IOException("Unreadable image")
    }

    override fun invalidate() {
        executor.shutdown()
        super.invalidate()
    }

    companion object {
        const val NAME = "AquaQrImage"

        // Exceeds the 4-module quiet zone of any QR version.
        private const val QUIET_ZONE_DIVISOR = 8

        // Caps bitmap memory for large camera photos.
        private const val MAX_SIDE_PX = 2048
    }
}

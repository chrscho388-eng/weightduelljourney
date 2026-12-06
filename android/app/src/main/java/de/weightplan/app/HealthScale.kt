package de.weightplan.app

import android.content.Context
import android.content.Intent
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.WeightRecord
import androidx.health.connect.client.request.ReadRecordsRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import java.time.Instant
import java.time.ZoneId

/**
 * Weighings from Health Connect (e.g. written there by the scale's app). Called from Java on a
 * background thread, so the suspend calls simply block.
 */
object HealthScale {
    private val PERM = HealthPermission.getReadPermission(WeightRecord::class)

    /** true when Health Connect is installed and usable. */
    @JvmStatic
    fun available(ctx: Context): Boolean =
        HealthConnectClient.getSdkStatus(ctx) == HealthConnectClient.SDK_AVAILABLE

    @JvmStatic
    fun granted(ctx: Context): Boolean = runBlocking {
        HealthConnectClient.getOrCreate(ctx).permissionController.getGrantedPermissions().contains(PERM)
    }

    /** The screen that asks for the permission to read weight; start it with startActivityForResult. */
    @JvmStatic
    fun permissionIntent(ctx: Context): Intent =
        PermissionController.createRequestPermissionResultContract().createIntent(ctx, setOf(PERM))

    /** First weighing of each local day since fromMs: {"2026-12-06":{"kg":88.9,"at":"07:12"}}. */
    @JvmStatic
    fun read(ctx: Context, fromMs: Long): String = runBlocking {
        val client = HealthConnectClient.getOrCreate(ctx)
        val res = client.readRecords(
            ReadRecordsRequest(
                recordType = WeightRecord::class,
                timeRangeFilter = TimeRangeFilter.after(Instant.ofEpochMilli(fromMs)),
                ascendingOrder = true
            )
        )
        val zone = ZoneId.systemDefault()
        val out = JSONObject()
        for (r in res.records) {
            val t = r.time.atZone(zone)
            val day = t.toLocalDate().toString()
            if (!out.has(day)) {
                out.put(day, JSONObject().put("kg", r.weight.inKilograms).put("at", String.format("%02d:%02d", t.hour, t.minute)))
            }
        }
        out.toString()
    }
}

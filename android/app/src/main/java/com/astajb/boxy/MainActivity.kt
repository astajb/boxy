package com.astajb.boxy

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.print.PrintAttributes
import android.print.PrintManager
import android.text.InputType
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning

class MainActivity : Activity() {

    private val ink = Color.parseColor("#141414")
    private val mute = Color.parseColor("#8A8A8A")
    private val line = Color.parseColor("#EFEFEF")

    private lateinit var root: FrameLayout
    private var web: WebView? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var progress: View? = null
    private var pendingUrl: String? = null
    private var pendingJs: String? = null
    private var resumed = false

    private val prefs by lazy { getSharedPreferences("boxy", Context.MODE_PRIVATE) }
    private var server: String?
        get() = prefs.getString("server", null)
        set(v) = prefs.edit().putString("server", v).apply()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        root = FrameLayout(this).apply { setBackgroundColor(Color.WHITE) }
        if (Build.VERSION.SDK_INT >= 35) {
            // Android 15 draws apps edge to edge: keep content clear of the bars and keyboard.
            root.setOnApplyWindowInsetsListener { v, insets ->
                val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.ime())
                v.setPadding(i.left, i.top, i.right, i.bottom)
                WindowInsets.CONSUMED
            }
        }
        setContentView(root)
        server?.let { saved -> server = normalize(saved) }
        if (server == null) showSetup() else showMain()
    }

    // ---- setup screen --------------------------------------------------------

    private fun showSetup() {
        web?.destroy(); web = null
        root.removeAllViews()

        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(28), dp(72), dp(28), dp(28))
        }
        col.addView(TextView(this).apply {
            text = "Boxy"
            setTextColor(ink); textSize = 34f; typeface = Typeface.DEFAULT_BOLD
        })
        col.addView(TextView(this).apply {
            text = "Enter the address of your Boxy server."
            setTextColor(mute); textSize = 15f
            setPadding(0, dp(6), 0, dp(28))
        })
        val input = EditText(this).apply {
            setText(server ?: "http://")
            hint = "http://192.168.1.50:8892"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_URI
            isSingleLine = true
            setTextColor(ink); textSize = 17f
            setPadding(dp(16), dp(14), dp(16), dp(14))
            background = rounded(Color.WHITE, dp(14).toFloat(), Color.parseColor("#E0E0E0"))
            setSelection(text.length)
        }
        col.addView(input, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        col.addView(pill("Connect") {
            val url = normalize(input.text.toString())
            if (url == null) {
                Toast.makeText(this, "That doesn't look like an address.", Toast.LENGTH_SHORT).show()
            } else {
                server = url
                showMain()
            }
        }, LinearLayout.LayoutParams(MATCH_PARENT, dp(56)).apply { topMargin = dp(16) })
        col.addView(TextView(this).apply {
            text = "It's the same address you open Boxy with in a browser. You can change it later by long-pressing Scan."
            setTextColor(mute); textSize = 13f
            setPadding(0, dp(18), 0, 0)
        })
        root.addView(col)
    }

    private fun normalize(raw: String): String? {
        // Phone keyboards love adding a trailing period or space; strip those.
        var s = raw.trim().trimEnd('/', '.', ',', ' ')
        while (s.startsWith("http://http")) s = s.removePrefix("http://")
        if (s.isEmpty() || s == "http:" || s == "https:") return null
        if (!s.startsWith("http://") && !s.startsWith("https://")) s = "http://$s"
        val uri = Uri.parse(s)
        val host = uri.host ?: return null
        if (!URLUtil.isValidUrl(s) || host.isEmpty() || host.endsWith(".")) return null
        // Reject a port that isn't a plain number (e.g. "8892." ).
        val authority = uri.encodedAuthority ?: return null
        val portPart = authority.substringAfterLast(':', "")
        if (authority.contains(':') && !authority.endsWith("]") && portPart.toIntOrNull() == null) return null
        return s
    }

    // ---- main screen ---------------------------------------------------------

    @SuppressLint("SetJavaScriptEnabled")
    private fun showMain() {
        root.removeAllViews()
        val col = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }

        val wv = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.userAgentString = settings.userAgentString + " BoxyApp/1"
            webViewClient = BoxyClient()
            webChromeClient = BoxyChrome()
            addJavascriptInterface(Bridge(), "BoxyApp")
            setDownloadListener { url, ua, disposition, mime, _ -> download(url, ua, disposition, mime) }
        }
        web = wv
        val bar0 = View(this).apply { setBackgroundColor(ink); visibility = View.INVISIBLE }
        progress = bar0
        col.addView(bar0, LinearLayout.LayoutParams(0, dp(2)))
        col.addView(wv, LinearLayout.LayoutParams(MATCH_PARENT, 0, 1f))

        // Bottom bar with the Scan button.
        val bar = LinearLayout(this).apply {
            setPadding(dp(16), dp(10), dp(16), dp(12))
            setBackgroundColor(Color.WHITE)
        }
        val scan = pill("Scan label") { scan() }
        scan.setOnLongClickListener { changeServer(); true }
        bar.addView(scan, LinearLayout.LayoutParams(MATCH_PARENT, dp(54)))

        col.addView(View(this).apply { setBackgroundColor(line) }, LinearLayout.LayoutParams(MATCH_PARENT, 1))
        col.addView(bar, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        root.addView(col)

        wv.loadUrl(server!!)
    }

    private fun changeServer() {
        AlertDialog.Builder(this)
            .setTitle("Boxy server")
            .setMessage("Connected to:\n${server}")
            .setPositiveButton("Change") { _, _ -> showSetup() }
            .setNegativeButton("Cancel", null)
            .show()
    }

    // ---- scanning ------------------------------------------------------------

    /** Scan for a web page that asked (e.g. Move): hand the code back instead of navigating. */
    private fun scanForPage() {
        val options = GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .enableAutoZoom()
            .build()
        GmsBarcodeScanning.getClient(this, options).startScan()
            .addOnSuccessListener { found ->
                val code = codeFrom(found.rawValue ?: "")
                if (code == null) {
                    Toast.makeText(this, "That's not a Boxy label.", Toast.LENGTH_SHORT).show()
                } else {
                    runJs("window.__boxyScanResult && window.__boxyScanResult('$code')")
                }
            }
            .addOnFailureListener { e ->
                Toast.makeText(this, "Scanner unavailable: ${e.message}", Toast.LENGTH_LONG).show()
            }
    }

    private fun runJs(js: String) {
        if (resumed) web?.post { web?.evaluateJavascript(js, null) } else pendingJs = js
    }

    private fun codeFrom(raw: String): String? =
        (Regex("/t/([0-9A-Za-z]{4})(?![0-9A-Za-z])").find(raw)?.groupValues?.get(1)
            ?: raw.trim().takeIf { Regex("^[0-9A-Za-z]{4}$").matches(it) })?.uppercase()

    private fun scan() {
        val options = GmsBarcodeScannerOptions.Builder()
            .setBarcodeFormats(Barcode.FORMAT_QR_CODE)
            .enableAutoZoom()
            .build()
        GmsBarcodeScanning.getClient(this, options).startScan()
            .addOnSuccessListener { code -> openScanned(code.rawValue ?: "") }
            .addOnFailureListener { e ->
                Toast.makeText(this, "Scanner unavailable: ${e.message}", Toast.LENGTH_LONG).show()
            }
    }

    private fun openScanned(raw: String) {
        val code = codeFrom(raw)
        if (code == null) {
            Toast.makeText(this, "That's not a Boxy label.", Toast.LENGTH_SHORT).show()
            return
        }
        // Always open on our own server, even if the label was printed with an older address.
        // The scanner screen may still be closing, so load once we're back on screen.
        open("${server}/t/${code.uppercase()}")
    }

    private fun open(url: String) {
        if (resumed) {
            web?.post { web?.loadUrl(url) }
        } else {
            pendingUrl = url
        }
    }

    override fun onResume() {
        super.onResume()
        resumed = true
        web?.onResume()
        web?.resumeTimers()
        pendingUrl?.let { url ->
            pendingUrl = null
            web?.postDelayed({ web?.loadUrl(url) }, 150)
        }
        pendingJs?.let { js ->
            pendingJs = null
            web?.postDelayed({ web?.evaluateJavascript(js, null) }, 150)
        }
    }

    override fun onPause() {
        resumed = false
        super.onPause()
    }

    // ---- web view plumbing ---------------------------------------------------

    private val timeout = Runnable {
        val wv = web ?: return@Runnable
        if (wv.progress < 100) {
            wv.stopLoading()
            showError(wv, "Timed out after 15 seconds")
        }
    }

    private fun showError(view: WebView, detail: String) {
        val safe = server!!.replace("<", "&lt;") + "<br><small>" + detail.replace("<", "&lt;") + "</small>"
        view.loadDataWithBaseURL(null, """
            <html><body style="font-family:sans-serif;padding:40px 28px;color:#141414">
            <h2 style="margin:0 0 8px">Can't reach Boxy</h2>
            <p style="color:#8a8a8a;margin:0 0 24px">Tried $safe<br><br>Check that you're on your home network and the server is running.</p>
            <a href="${server}" style="display:block;text-align:center;background:#141414;color:#fff;padding:16px;border-radius:14px;text-decoration:none;font-weight:600">Try again</a>
            <p style="color:#8a8a8a;font-size:13px;margin-top:20px">Long-press Scan to change the address.</p>
            </body></html>""".trimIndent(), "text/html", "utf-8", null)
    }

    private inner class BoxyClient : WebViewClient() {
        override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
            view.removeCallbacks(timeout)
            if (url != null && url.startsWith("http")) view.postDelayed(timeout, 15_000)
        }

        override fun onPageFinished(view: WebView, url: String?) {
            view.removeCallbacks(timeout)
        }

        override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
            val host = Uri.parse(server).host
            if (req.url.host == host) return false
            startActivity(Intent(Intent.ACTION_VIEW, req.url))
            return true
        }

        override fun onReceivedHttpError(view: WebView, req: WebResourceRequest, resp: android.webkit.WebResourceResponse) {
            // Boxy's own 404 page is fine to show; only blank-bodied failures need help.
            if (req.isForMainFrame && resp.statusCode >= 500) {
                Toast.makeText(this@MainActivity, "Boxy server error (${resp.statusCode})", Toast.LENGTH_LONG).show()
            }
        }

        override fun onReceivedError(view: WebView, req: WebResourceRequest, err: WebResourceError) {
            if (!req.isForMainFrame) return
            view.removeCallbacks(timeout)
            showError(view, err.description.toString())
        }
    }

    private inner class BoxyChrome : WebChromeClient() {
        override fun onProgressChanged(view: WebView, newProgress: Int) {
            val p = progress ?: return
            val parentWidth = (p.parent as? View)?.width ?: 0
            p.layoutParams = p.layoutParams.apply { width = parentWidth * newProgress / 100 }
            p.visibility = if (newProgress in 1..99) View.VISIBLE else View.INVISIBLE
        }

        override fun onShowFileChooser(
            view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams
        ): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = callback
            return try {
                val pick = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "*/*"
                }
                startActivityForResult(pick, PICK_FILE)
                true
            } catch (e: Exception) {
                fileCallback = null
                false
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == PICK_FILE) {
            val uri = if (resultCode == RESULT_OK) data?.data else null
            fileCallback?.onReceiveValue(uri?.let { arrayOf(it) })
            fileCallback = null
        }
    }

    /** Lets the web pages ask the app to print, since window.print() does nothing in a WebView. */
    private inner class Bridge {
        @JavascriptInterface
        fun scan() {
            runOnUiThread { scanForPage() }
        }

        @JavascriptInterface
        fun print() {
            runOnUiThread {
                val wv = web ?: return@runOnUiThread
                val pm = getSystemService(Context.PRINT_SERVICE) as PrintManager
                val name = "Boxy label"
                pm.print(name, wv.createPrintDocumentAdapter(name),
                    PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.NA_LETTER).build())
            }
        }
    }

    private fun download(url: String, ua: String, disposition: String?, mime: String?) {
        try {
            val name = URLUtil.guessFileName(url, disposition, mime)
            val req = DownloadManager.Request(Uri.parse(url)).apply {
                addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url) ?: "")
                addRequestHeader("User-Agent", ua)
                setTitle(name)
                setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
            }
            (getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(req)
            Toast.makeText(this, "Saving $name to Downloads", Toast.LENGTH_SHORT).show()
        } catch (e: Exception) {
            Toast.makeText(this, "Download failed: ${e.message}", Toast.LENGTH_LONG).show()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        val wv = web
        if (wv != null && wv.canGoBack()) wv.goBack() else super.onBackPressed()
    }

    // ---- small view helpers --------------------------------------------------

    private fun pill(label: String, onClick: () -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        setTextColor(Color.WHITE)
        setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
        typeface = Typeface.DEFAULT_BOLD
        gravity = Gravity.CENTER
        stateListAnimator = null
        background = rounded(ink, dp(14).toFloat())
        setOnClickListener { onClick() }
    }

    private fun rounded(fill: Int, radius: Float, stroke: Int? = null) = GradientDrawable().apply {
        setColor(fill)
        cornerRadius = radius
        if (stroke != null) setStroke(dp(1), stroke)
    }

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    companion object {
        private const val PICK_FILE = 41
    }
}

package com.pyboceto.app

import android.content.Context
import android.text.InputType
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.webkit.WebView

/** WebView que pide al teclado no corregir ni predecir palabras: en código estorba. */
class VistaWeb(ctx: Context) : WebView(ctx) {
    @Volatile var tecladoCodigo = true

    override fun onCreateInputConnection(info: EditorInfo): InputConnection? {
        val c = super.onCreateInputConnection(info)
        if (tecladoCodigo && info.inputType and InputType.TYPE_MASK_CLASS == InputType.TYPE_CLASS_TEXT) {
            info.inputType = (info.inputType and (InputType.TYPE_MASK_VARIATION or InputType.TYPE_TEXT_FLAG_AUTO_CORRECT or InputType.TYPE_TEXT_FLAG_AUTO_COMPLETE).inv()) or
                InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS
        }
        return c
    }
}

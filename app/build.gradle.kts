import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("com.chaquo.python")
}

// Firma propia: firma/firma.properties (no se sube a git). Sin ella se usa la de depuración.
val firma = Properties().apply {
    val f = rootProject.file("firma/firma.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}

android {
    namespace = "com.pyboceto.app"
    compileSdk = 36
    defaultConfig {
        applicationId = "com.pyboceto.app"
        minSdk = 24
        targetSdk = 35
        versionCode = 2
        versionName = "1.0.1"
        // Teléfonos de 64 y 32 bits. Para el emulador: -Pabis=x86_64
        ndk { abiFilters += (project.findProperty("abis") as String? ?: "arm64-v8a,armeabi-v7a").split(",") }
    }
    signingConfigs {
        if (!firma.isEmpty) create("propia") {
            storeFile = rootProject.file("firma/pyboceto.jks")
            storePassword = firma.getProperty("clave")
            keyAlias = "pyboceto"
            keyPassword = firma.getProperty("clave")
        }
    }
    buildTypes {
        release { signingConfig = signingConfigs.findByName("propia") ?: signingConfigs.getByName("debug") }
    }
    buildFeatures { aidl = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin { compilerOptions { jvmTarget.set(org.jetbrains.kotlin.gradle.dsl.JvmTarget.JVM_17) } }

chaquopy {
    defaultConfig {
        version = "3.11" // última versión con soporte para teléfonos de 32 bits
        pip { install("-r", rootProject.file("requirements.txt").path) }
        // Jedi y parso leen sus propios archivos (.pyi, gramáticas) desde el disco.
        extractPackages("jedi", "parso")
    }
}

dependencies {
    implementation("androidx.core:core:1.16.0")
    implementation("androidx.webkit:webkit:1.14.0")
}

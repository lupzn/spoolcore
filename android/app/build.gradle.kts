import java.util.Properties

plugins {
    id("com.android.application")
}

// Release signing comes from android/keystore.properties (gitignored, keystore outside the repo).
val keystoreProps = Properties().apply {
    val f = rootProject.file("keystore.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
val hasKeystore = keystoreProps.getProperty("storeFile") != null

// Optional, from android/local.properties (gitignored):
//   spoolcore.defaultServer  address the app tries without asking, for a personal build (e.g. http://192.168.1.50:3080/)
//   spoolcore.testServer     a throwaway instance the unit tests may write their diagnostics to
val localProps = Properties().apply {
    val f = rootProject.file("local.properties")
    if (f.exists()) f.inputStream().use { load(it) }
}
fun local(name: String): String = (localProps.getProperty(name) ?: "").trim()

android {
    namespace = "de.lupzn.spoolcore"
    compileSdk = 34

    defaultConfig {
        applicationId = "de.lupzn.spoolcore"
        minSdk = 26
        targetSdk = 34
        versionCode = 10
        versionName = "1.0.0"
        buildConfigField("String", "DEFAULT_SERVER", "\"" + local("spoolcore.defaultServer") + "\"")
    }

    signingConfigs {
        if (hasKeystore) {
            create("release") {
                storeFile = file(keystoreProps.getProperty("storeFile"))
                storePassword = keystoreProps.getProperty("storePassword")
                keyAlias = keystoreProps.getProperty("keyAlias")
                keyPassword = keystoreProps.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = if (hasKeystore) signingConfigs.getByName("release") else signingConfigs.getByName("debug")
        }
    }

    buildFeatures {
        buildConfig = true
    }

    // github: the APK from the GitHub releases, which points to new releases in its settings.
    // play: the Play Store build, which never updates itself; the store does that.
    flavorDimensions += "store"
    productFlavors {
        create("github") {
            dimension = "store"
            buildConfigField("String", "UPDATE_CHANNEL", "\"github\"")
        }
        create("play") {
            dimension = "store"
            buildConfigField("String", "UPDATE_CHANNEL", "\"play\"")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    testOptions {
        unitTests.all {
            it.systemProperty("spoolcore.liveServer", local("spoolcore.defaultServer"))
            it.systemProperty("spoolcore.testServer", local("spoolcore.testServer"))
        }
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    // org.json is part of Android, but not of the stubs the unit tests run against
    testImplementation("org.json:json:20240303")
}

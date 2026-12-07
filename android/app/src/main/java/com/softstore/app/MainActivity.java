package com.softstore.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void load() {
        super.load();
        registerPlugin(ApkDownloaderPlugin.class);
    }
}

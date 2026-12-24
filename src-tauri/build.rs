use std::{env, path::PathBuf, process::Command};
fn main() {
    let dir = PathBuf::from(env::var_os("OUT_DIR").unwrap());
    let obj = dir.join("auth.o");
    println!("cargo:rerun-if-changed=src/auth.m");
    let status = Command::new("/usr/bin/xcrun")
        .args([
            "clang",
            "-arch",
            "arm64",
            "-fobjc-arc",
            "-fblocks",
            "-c",
            "src/auth.m",
            "-o",
        ])
        .arg(&obj)
        .status()
        .expect("Compile LocalAuthentication bridge");
    assert!(status.success());
    println!("cargo:rustc-link-arg={}", obj.display());
    println!("cargo:rustc-link-lib=framework=LocalAuthentication");
    println!("cargo:rustc-link-lib=framework=Foundation");
    tauri_build::build()
}

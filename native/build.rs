use std::{env, path::PathBuf, process::Command};

fn main() {
    for path in [
        "Cargo.toml",
        "bundle.mjs",
        "bridge.ts",
        "../package-lock.json",
        "../shared",
        "../client/src/cardActions.ts",
    ] {
        println!("cargo:rerun-if-changed={path}");
    }
    let output = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo output directory"));
    let success = Command::new("node")
        .arg("bundle.mjs")
        .arg(output.join("bridge.js"))
        .status()
        .expect("Node.js is required to build the TypeScript bridge");
    assert!(
        success.success(),
        "Could not bundle the TypeScript bridge. Install the repository's npm dependencies."
    );
}

#![cfg_attr(
    all(not(debug_assertions), target_os = "windows"),
    windows_subsystem = "windows"
)]

#[tauri::command]
fn write_backup(folder: String, json: String, xls: String) -> Result<String, String> {
    let dir = std::path::PathBuf::from(&folder);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    std::fs::write(dir.join("warehouse-backup.json"), json).map_err(|e| e.to_string())?;
    let xls_path = dir.join("warehouse-backup.xls");
    std::fs::write(&xls_path, xls).map_err(|e| e.to_string())?;
    Ok(xls_path.to_string_lossy().into_owned())
}

#[tauri::command]
fn read_backup(folder: String) -> Result<String, String> {
    let path = std::path::PathBuf::from(&folder).join("warehouse-backup.json");
    std::fs::read_to_string(path).map_err(|e| e.to_string())
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![write_backup, read_backup])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

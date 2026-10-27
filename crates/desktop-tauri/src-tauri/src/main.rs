// En release, Windows no abre consola junto a la ventana.
#![cfg_attr(all(not(debug_assertions), windows), windows_subsystem = "windows")]

fn main() {
    agent_team_desktop::app::run();
}

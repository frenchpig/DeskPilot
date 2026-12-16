# Valores compartidos por build-windows.sh y publish-release.sh (se incluye con `source`).
# Todo se puede sobrescribir con variables de entorno.

# Repositorio público solo de lanzamientos; el updater lee de aquí `latest.json`.
: "${DESKPILOT_RELEASES_REPO:=frenchpig/deskpilot-releases}"
# Cuenta de GitHub con acceso de escritura a ese repositorio.
: "${DESKPILOT_GH_ACCOUNT:=frenchpig}"
# Clave privada de firma del updater (fuera del repo). Su contraseña va en TAURI_SIGNING_PRIVATE_KEY_PASSWORD
# o, si no está definida, en `<clave>.pass` junto a la clave.
: "${DESKPILOT_SIGNING_KEY:=$HOME/.tauri/deskpilot.key}"

//! Devuelve las arenas libres de la compilación visual inicial al sistema.

/// Se llama una vez, después del primer renderizado, fuera del hilo gráfico.
/// Solo afecta memoria ya liberada de glibc; no invalida objetos vivos ni cambia el asignador.
pub fn release_startup_allocations() {
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    {
        // SAFETY: malloc_trim no recibe punteros y glibc sincroniza sus arenas internamente.
        unsafe { libc::malloc_trim(0); }
    }
}

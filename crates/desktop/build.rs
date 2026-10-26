fn main() {
    slint_build::compile_with_config("ui/main.slint", slint_build::CompilerConfiguration::new().with_style("fluent".into())).expect("interfaz Slint válida");
    // La ventana se compone mediante el intérprete para admitir plugins visuales.
    // Valida su fuente arriba, pero incluye en Rust solo los DTO usados por la fachada.
    slint_build::compile("ui/types.slint").expect("tipos Slint válidos");
}

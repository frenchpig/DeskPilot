//! Convierte el módulo del SDK en un componente validado sin adaptadores WASI.
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args_os().skip(1);
    let input = args.next().ok_or("uso: agent-team-plugin-pack modulo.wasm componente.wasm")?;
    let output = args.next().ok_or("falta destino del componente")?;
    if args.next().is_some() { return Err("demasiados argumentos".into()); }
    let module = std::fs::read(input)?;
    let component = wit_component::ComponentEncoder::default().module(&module)?.validate(true).encode()?;
    std::fs::write(output, component)?;
    Ok(())
}

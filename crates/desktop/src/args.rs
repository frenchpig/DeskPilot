//! Opciones de lanzamiento sin modificar variables globales del proceso.
use std::path::PathBuf;
#[derive(Default)]
pub struct Args {
    pub software: bool,
    pub no_motion: bool,
    pub config: Option<PathBuf>,
    pub screenshot: Option<PathBuf>,
    pub screenshot_view: Option<String>,
    pub measure_render: Option<PathBuf>,
    pub test_ui: Option<PathBuf>,
    pub help: bool,
}
impl Args {
    pub fn parse(arguments: impl IntoIterator<Item = String>) -> Result<Self, String> {
        let mut args = Self::default();
        let mut input = arguments.into_iter();
        while let Some(argument) = input.next() {
            match argument.as_str() {
                "--software" => args.software = true,
                "--no-motion" => args.no_motion = true,
                "--safe-mode" => {}
                "--help" | "-h" => args.help = true,
                "--config" => args.config = Some(std::path::absolute(input.next().ok_or("--config necesita ruta")?).map_err(|e| e.to_string())?),
                "--screenshot" => args.screenshot = Some(PathBuf::from(input.next().ok_or("--screenshot necesita ruta")?)),
                "--screenshot-view" => {
                    let view = input.next().ok_or("--screenshot-view necesita vista")?;
                    if !["chat", "appearance", "settings", "missions"].contains(&view.as_str()) {
                        return Err("vista de captura desconocida".into());
                    }
                    args.screenshot_view = Some(view);
                }
                "--measure-render" => args.measure_render = Some(PathBuf::from(input.next().ok_or("--measure-render necesita ruta")?)),
                "--test-ui" => args.test_ui = Some(PathBuf::from(input.next().ok_or("--test-ui necesita guion")?)),
                _ => return Err(format!("opción desconocida: {argument}")),
            }
        }
        if args.screenshot.is_some() && args.measure_render.is_some() {
            return Err("elige captura o medición de renderizado, no ambas".into());
        }
        if args.test_ui.is_some() && (args.screenshot.is_some() || args.measure_render.is_some()) {
            return Err("--test-ui no se combina con captura o medición automática".into());
        }
        if args.screenshot_view.is_some() && args.screenshot.is_none() {
            return Err("--screenshot-view requiere --screenshot".into());
        }
        Ok(args)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn validates_flags_without_changing_environment() {
        assert!(Args::parse(["--config".into()]).is_err());
        assert!(Args::parse(["--unknown".into()]).is_err());
        let args = Args::parse(["--software".into(), "--no-motion".into(), "--safe-mode".into()]).unwrap();
        assert!(args.software && args.no_motion);
    }
}

import { describe, expect, it } from 'vitest';
import { looksWindows, matchDirs, parentPath, splitInput, withSlash } from './path-pick.ts';

describe('selector de carpetas', () => {
  it('parte la ruta en base y filtro', () => {
    expect(splitInput('~/vacio/ag')).toEqual({ base: '~/vacio/', filter: 'ag' });
    expect(splitInput('~')).toEqual({ base: '~/', filter: '' });
    expect(splitInput('~/')).toEqual({ base: '~/', filter: '' });
    expect(splitInput('abc')).toEqual({ base: '', filter: 'abc' });
    expect(splitInput('/')).toEqual({ base: '/', filter: '' });
  });

  it('sube un nivel solo con el filtro vacío', () => {
    expect(parentPath('~/vacio/agent/')).toBe('~/vacio/');
    expect(parentPath('/home/wiwo/')).toBe('/home/');
    expect(parentPath('/home/')).toBe('/');
    expect(parentPath('~/vacio/ag')).toBeNull();
    expect(parentPath('/')).toBeNull();
    expect(parentPath('')).toBeNull();
    expect(parentPath('~/')).toBeNull();
    expect(parentPath('~/', '/home')).toBe('/home/');
  });

  it('withSlash no duplica la barra', () => {
    expect(withSlash('/a')).toBe('/a/');
    expect(withSlash('/a/')).toBe('/a/');
  });

  it('las ocultas solo salen si el filtro empieza por punto', () => {
    const dirs = ['.config', 'Documentos', 'vacio', 'proyectos'];
    expect(matchDirs(dirs, '')).toEqual(['Documentos', 'vacio', 'proyectos']);
    expect(matchDirs(dirs, '.c')).toEqual(['.config']);
    expect(matchDirs(dirs, 'doc')).toEqual(['Documentos']);
    expect(matchDirs(dirs, 'zzz')).toEqual([]);
  });

  it('reconoce rutas de Windows', () => {
    expect(looksWindows('C:\\Users\\wiwo\\proj')).toBe(true);
    expect(looksWindows('c:/Users/wiwo')).toBe(true);
    expect(looksWindows('\\\\wsl$\\Ubuntu\\home')).toBe(true);
    expect(looksWindows('dir\\sub')).toBe(true);
    expect(looksWindows('/home/wiwo/proj')).toBe(false);
    expect(looksWindows('~/proj')).toBe(false);
  });
});

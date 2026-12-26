export const leaf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
export const parent = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
export const join = (path: string, name: string) => (path ? path + '/' + name : name)
export const under = (file: string, path: string) => file === path || file.startsWith(path + '/')

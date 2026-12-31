/** A picture imported by the page is served as a file, and the import is its address. */
declare module '*.png' {
  const url: string
  export default url
}

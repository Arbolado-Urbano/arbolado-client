// Only Node's console is needed from Node in the tests: typing it here keeps Node's globals out of the browser code
declare module 'node:console' {
  /** Node's own console, which happy-dom logs to. */
  const console: Console
  export default console
}

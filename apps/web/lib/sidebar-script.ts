export const SIDEBAR_KEY = "sidebar";
export const COLLAPSED = "collapsed";

/**
 * Runs in the <head>, before the first paint: a sidebar left collapsed does not flash wide on a
 * reload. The attribute on <html> is what the rail: styles follow (globals.css).
 */
export const SIDEBAR_SCRIPT = `try{if(localStorage.getItem("${SIDEBAR_KEY}")==="${COLLAPSED}")document.documentElement.dataset.sidebar="${COLLAPSED}"}catch{}`;

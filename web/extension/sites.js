// Keep the path restriction on shared hosting. An origin alone opts in its whole site.
const defaults = ["https://anaxonda.github.io/epub-tools/", "https://anaxonda.github.io/dala/"];

export function siteAddress(value) {
    if (typeof value !== "string" || !/^https?:\/\//i.test(value) || /[?#*\\\s]/.test(value)) return;
    try {
        const url = new URL(value);
        if (!url.hostname || url.username || url.password) return;
        return url.href;
    } catch {
        return;
    }
}

export function approved(url, extra) {
    const matches = value => {
        const address = siteAddress(value);
        if (!address) return false;
        const {origin, pathname} = new URL(address);
        if (url.origin !== origin) return false;
        return url.pathname === pathname || url.pathname.startsWith(pathname.endsWith("/") ? pathname : pathname + "/");
    };
    return defaults.some(matches) || (Array.isArray(extra) && extra.some(matches));
}

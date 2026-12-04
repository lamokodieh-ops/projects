// Apply a saved theme before the page paints. With no choice saved, the system setting decides.
// This lives in a file, not an inline script, so the Content-Security-Policy can allow FeedMe's own scripts only.
try {
    var savedTheme = localStorage.getItem('feedme-theme');
    if (savedTheme === 'light' || savedTheme === 'dark') document.documentElement.setAttribute('data-theme', savedTheme);
} catch (e) {}

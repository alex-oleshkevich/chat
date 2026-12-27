(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const wide = matchMedia('(min-width: 768px)');
    const apply = () => {
        const theme = localStorage.getItem('theme') ?? 'system';
        const isDark = theme === 'dark' || (theme === 'system' && dark.matches);
        document.documentElement.classList.toggle('dark', isDark);
        // The bar of the installed app continues what lies under it: the menu on a computer, the page on a phone.
        const [light, night] = wide.matches ? ['#f3f3f5', '#0c0c0e'] : ['#ffffff', '#141416'];
        document.querySelector('meta[name=theme-color]')?.setAttribute('content', isDark ? night : light);
    };

    apply();
    dark.addEventListener('change', apply);
    wide.addEventListener('change', apply);
    addEventListener('storage', apply);
    addEventListener('themechange', apply);
})();

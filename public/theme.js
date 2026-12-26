(() => {
    const dark = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
        const theme = localStorage.getItem('theme') ?? 'system';
        document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && dark.matches));
    };

    apply();
    dark.addEventListener('change', apply);
    addEventListener('storage', apply);
    addEventListener('themechange', apply);
})();

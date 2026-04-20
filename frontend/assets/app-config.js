(function (w) {
    var explicit = w.SMMS_CONFIG || {};
    var host = (w.location && w.location.hostname) || '';
    var port = (w.location && w.location.port) || '';
    var isLocalHost = host === 'localhost' || host === '127.0.0.1';

    var defaultApiBase = (isLocalHost && port === '5500')
        ? 'http://localhost:3000'
        : ((w.location && w.location.origin) || 'http://localhost:3000');

    var apiBase = String(explicit.API_BASE || defaultApiBase).replace(/\/$/, '');
    var socketUrl = String(explicit.SOCKET_URL || apiBase).replace(/\/$/, '');

    w.SMMS_CONFIG = {
        API_BASE: apiBase,
        SOCKET_URL: socketUrl
    };

    w.smmsApiUrl = function (path) {
        var cleanPath = String(path || '');
        if (!cleanPath.startsWith('/')) {
            cleanPath = '/' + cleanPath;
        }
        return w.SMMS_CONFIG.API_BASE + cleanPath;
    };
})(window);

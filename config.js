/**
 * Общая конфигурация турнирной панели (decktorgames-ui/turnir).
 * Код комнаты (room) должен совпадать с app/src/main/assets/www/js/tournament_config.js в репозитории My-game.
 */
window.TOURNAMENT_CONFIG = {
    room: "ntrhunter-turnir-2026",
    peerPrefix: "tf-",
    // Сигнальный сервер WebRTC по умолчанию (PeerJS Cloud over HTTPS/WSS)
    peerOptions: {
        host: "0.peerjs.com",
        port: 443,
        path: "/",
        secure: true,
        pingInterval: 5000,
        config: {
            iceServers: [
                { urls: "stun:stun.l.google.com:19302" },
                { urls: "stun:stun1.l.google.com:19302" },
                { urls: "stun:stun2.l.google.com:19302" },
                { urls: "stun:stun.cloudflare.com:3478" }
                // Опционально для сетей со строгим симметричным NAT добавьте TURN-сервер:
                // { urls: "turn:your-turn-host:3478", username: "...", credential: "..." }
            ]
        }
    }
};

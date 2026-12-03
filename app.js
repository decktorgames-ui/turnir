(function () {
    "use strict";

    var BASE_CFG = window.TOURNAMENT_CONFIG || {};
    var STORAGE_ROOM_KEY = "turnir_room_v1";
    var STORAGE_SERVER_KEY = "turnir_server_override_v1";

    var el = {
        roomInput: document.getElementById("room-input"),
        btnConnect: document.getElementById("btn-connect"),
        btnRetryRoom: document.getElementById("btn-retry-room"),
        statusIndicator: document.getElementById("status-indicator"),
        statusText: document.getElementById("status-text"),
        metaSource: document.getElementById("meta-source"),
        metaCamera: document.getElementById("meta-camera"),
        metaResolution: document.getElementById("meta-resolution"),
        videoStage: document.getElementById("video-stage"),
        video: document.getElementById("remote-video"),
        visibilityAlert: document.getElementById("visibility-alert"),
        cameraHud: document.getElementById("camera-hud"),
        stageOverlay: document.getElementById("stage-overlay"),
        overlayTitle: document.getElementById("overlay-title"),
        overlayDesc: document.getElementById("overlay-desc"),
        btnCamFront: document.getElementById("btn-cam-front"),
        btnCamRear: document.getElementById("btn-cam-rear"),
        btnCamToggle: document.getElementById("btn-cam-toggle"),
        btnAudioToggle: document.getElementById("btn-audio-toggle"),
        btnSnapshot: document.getElementById("btn-snapshot"),
        btnFullscreen: document.getElementById("btn-fullscreen"),
        playersCount: document.getElementById("players-count"),
        playerList: document.getElementById("player-list"),
        btnLocalTest: document.getElementById("btn-local-test"),
        btnOverlayLocal: document.getElementById("btn-overlay-local"),
        linkPlayerSim: document.getElementById("link-player-sim"),
        signalingLabel: document.getElementById("signaling-label"),
        btnSettingsToggle: document.getElementById("btn-settings-toggle"),
        settingsForm: document.getElementById("settings-form"),
        cfgHost: document.getElementById("cfg-host"),
        cfgPort: document.getElementById("cfg-port"),
        cfgPath: document.getElementById("cfg-path"),
        cfgTurn: document.getElementById("cfg-turn"),
        btnResetSettings: document.getElementById("btn-reset-settings"),
        eventLog: document.getElementById("event-log"),
        btnClearLog: document.getElementById("btn-clear-log")
    };

    var state = {
        room: "",
        peer: null,
        players: {}, // pid -> { pid, name, dataConn, mediaCall, stream, facing, cameraLabel, live, switching, visibility, lastSeen }
        selectedPid: null,
        localMode: false,
        localStream: null,
        localFacing: "user",
        localSwitching: false,
        roomConnected: false
    };

    function cleanRoom(raw) {
        return String(raw || "")
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9_-]/g, "")
            .slice(0, 32);
    }

    function facingLabel(facing) {
        if (facing === "environment") return "Внешняя (тыловая)";
        if (facing === "user") return "Внутренняя (фронтальная)";
        return "Не определена";
    }

    function addLog(message, kind) {
        var row = document.createElement("div");
        row.className = "log-entry" + (kind ? " " + kind : "");
        var t = document.createElement("time");
        t.textContent = new Date().toLocaleTimeString("ru-RU");
        var span = document.createElement("span");
        span.textContent = message;
        row.appendChild(t);
        row.appendChild(span);
        el.eventLog.prepend(row);
        while (el.eventLog.children.length > 80) {
            el.eventLog.removeChild(el.eventLog.lastChild);
        }
    }

    function setGlobalStatus(mode, text) {
        el.statusIndicator.setAttribute("data-state", mode);
        el.statusText.textContent = text;
    }

    function showOverlay(title, desc) {
        el.overlayTitle.textContent = title;
        el.overlayDesc.textContent = desc;
        el.stageOverlay.classList.remove("hidden");
    }

    function hideOverlay() {
        el.stageOverlay.classList.add("hidden");
    }

    function loadPeerOptions() {
        var defaults = BASE_CFG.peerOptions || {
            host: "0.peerjs.com",
            port: 443,
            path: "/",
            secure: true,
            config: { iceServers: [{ urls: "stun:stun.l.google.com:19302" }] }
        };
        var opts = JSON.parse(JSON.stringify(defaults));
        try {
            var raw = localStorage.getItem(STORAGE_SERVER_KEY);
            if (raw) {
                var saved = JSON.parse(raw);
                if (saved.host) opts.host = saved.host;
                if (saved.port) opts.port = Number(saved.port);
                if (saved.path) opts.path = saved.path;
                opts.secure = opts.port === 443 || opts.host === "0.peerjs.com" ? true : !!saved.secure;
                if (Array.isArray(saved.extraIceServers) && saved.extraIceServers.length > 0) {
                    opts.config = opts.config || {};
                    opts.config.iceServers = (opts.config.iceServers || []).concat(saved.extraIceServers);
                }
            }
        } catch (e) {}
        return opts;
    }

    function populateSettingsUi() {
        var opts = loadPeerOptions();
        el.cfgHost.value = opts.host || "0.peerjs.com";
        el.cfgPort.value = opts.port || 443;
        el.cfgPath.value = opts.path || "/";
        el.signalingLabel.textContent = (opts.host || "0.peerjs.com") + ":" + (opts.port || 443);
        try {
            var raw = localStorage.getItem(STORAGE_SERVER_KEY);
            var saved = raw ? JSON.parse(raw) : null;
            el.cfgTurn.value = saved && saved.extraIceServers && saved.extraIceServers.length
                ? JSON.stringify(saved.extraIceServers, null, 2)
                : "";
        } catch (e) {
            el.cfgTurn.value = "";
        }
    }

    function updatePlayerSimLink() {
        var r = state.room || cleanRoom(el.roomInput.value) || BASE_CFG.room || "ntrhunter-turnir-2026";
        el.linkPlayerSim.href = "player.html?room=" + encodeURIComponent(r);
    }

    function getActivePlayer() {
        if (!state.selectedPid) return null;
        return state.players[state.selectedPid] || null;
    }

    function updateCameraControls() {
        var canSwitch = false;
        var currentFacing = null;
        var isSwitching = false;
        var hasVideo = false;

        if (state.localMode) {
            hasVideo = !!(state.localStream && state.localStream.getVideoTracks().length > 0);
            canSwitch = hasVideo && !state.localSwitching;
            currentFacing = state.localFacing;
            isSwitching = state.localSwitching;
        } else {
            var p = getActivePlayer();
            if (p) {
                hasVideo = !!(p.stream && p.live);
                canSwitch = !!(p.dataConn && p.dataConn.open && !p.switching);
                currentFacing = p.facing;
                isSwitching = !!p.switching;
            }
        }

        el.btnCamFront.disabled = !canSwitch;
        el.btnCamRear.disabled = !canSwitch;
        el.btnCamToggle.disabled = !canSwitch;
        el.btnCamFront.classList.toggle("active", currentFacing === "user");
        el.btnCamRear.classList.toggle("active", currentFacing === "environment");
        el.btnCamToggle.querySelector("span").textContent = isSwitching
            ? "Переключение…"
            : "Переключить камеру";

        el.btnAudioToggle.disabled = !hasVideo || state.localMode;
        el.btnSnapshot.disabled = !hasVideo;
        el.btnFullscreen.disabled = !hasVideo;

        if (state.localMode) {
            el.btnAudioToggle.textContent = "Звук (локальный тест)";
        } else {
            el.btnAudioToggle.textContent = el.video.muted ? "Включить звук" : "Выключить звук";
        }

        el.metaCamera.textContent = currentFacing ? facingLabel(currentFacing) : "—";
        el.cameraHud.textContent = currentFacing
            ? "Камера: " + facingLabel(currentFacing) + (isSwitching ? " (переключение…)" : "")
            : "Камера: ожидание";
    }

    function renderPlayersList() {
        var pids = Object.keys(state.players);
        var liveCount = pids.filter(function (id) { return state.players[id].live; }).length;
        el.playersCount.textContent = liveCount + " в эфире";

        el.playerList.innerHTML = "";
        if (pids.length === 0) {
            var empty = document.createElement("div");
            empty.className = "player-empty";
            empty.textContent = "Нет активных подключений. Ожидание запуска игры…";
            el.playerList.appendChild(empty);
            return;
        }

        pids.forEach(function (pid) {
            var p = state.players[pid];
            var btn = document.createElement("button");
            btn.type = "button";
            btn.className = "player-item" + (!state.localMode && state.selectedPid === pid ? " selected" : "");

            var meta = document.createElement("div");
            meta.className = "player-meta";

            var nameEl = document.createElement("div");
            nameEl.className = "player-name";
            nameEl.textContent = p.name || pid;

            var detailEl = document.createElement("div");
            detailEl.className = "player-detail";
            var camShort = p.facing === "environment" ? "Внешняя" : "Внутренняя";
            var stateWord = p.live
                ? (p.visibility === "hidden" ? "Свёрнута!" : "В эфире")
                : "Нет видео";
            detailEl.textContent = stateWord + " · " + camShort;

            meta.appendChild(nameEl);
            meta.appendChild(detailEl);

            var dot = document.createElement("span");
            dot.className = "player-state-dot " + (p.live ? (p.visibility === "hidden" ? "bad" : "live") : "bad");

            btn.appendChild(meta);
            btn.appendChild(dot);

            btn.onclick = function () {
                if (state.localMode) stopLocalCamera();
                selectPlayer(pid);
            };
            el.playerList.appendChild(btn);
        });
    }

    function selectPlayer(pid) {
        state.selectedPid = pid;
        var p = state.players[pid];
        renderPlayersList();

        if (!p) {
            el.video.srcObject = null;
            el.metaSource.textContent = "—";
            el.metaResolution.textContent = "—";
            el.visibilityAlert.classList.remove("visible");
            if (state.roomConnected) {
                setGlobalStatus("waiting", "Ожидание потока игрока (комната «" + state.room + "»)");
                showOverlay(
                    "Ожидание потока с камеры игрока",
                    "Комната «" + state.room + "» открыта. Запустите APK-игру на устройстве игрока и выдайте доступ к камере и микрофону."
                );
            }
            updateCameraControls();
            return;
        }

        el.metaSource.textContent = p.name || p.pid;
        el.visibilityAlert.classList.toggle("visible", p.visibility === "hidden");

        if (p.stream && p.live) {
            if (el.video.srcObject !== p.stream) {
                el.video.srcObject = p.stream;
                el.video.play().catch(function () {});
            }
            hideOverlay();
            if (p.switching) {
                setGlobalStatus("switching", "Переключение камеры у игрока «" + p.name + "»…");
            } else {
                setGlobalStatus("live", "Активная трансляция — " + p.name);
            }
        } else {
            el.video.srcObject = null;
            el.metaResolution.textContent = "—";
            setGlobalStatus("waiting", "Ожидание видеопотока от " + p.name + "…");
            showOverlay(
                "Ожидание видео от «" + p.name + "»",
                "Канал управления установлен, ожидаем запуск видеопотока с устройства игрока."
            );
        }
        updateCameraControls();
    }

    function ensurePlayerRecord(pid, meta) {
        var m = meta || {};
        if (!state.players[pid]) {
            state.players[pid] = {
                pid: pid,
                name: m.name || m.device || pid,
                dataConn: null,
                mediaCall: null,
                stream: null,
                facing: m.facing || "user",
                cameraLabel: m.cameraLabel || "",
                live: false,
                switching: false,
                visibility: m.visibility || "visible",
                lastSeen: Date.now()
            };
        } else {
            var p = state.players[pid];
            if (m.name || m.device) p.name = m.name || m.device;
            if (m.facing) p.facing = m.facing;
            if (m.cameraLabel) p.cameraLabel = m.cameraLabel;
            if (m.visibility) p.visibility = m.visibility;
            p.lastSeen = Date.now();
        }
        return state.players[pid];
    }

    function handlePlayerStatus(p, msg) {
        if (msg.name || msg.device) p.name = msg.name || msg.device;
        if (msg.facing === "user" || msg.facing === "environment") {
            var changed = p.facing !== msg.facing;
            p.facing = msg.facing;
            if (changed) {
                addLog(p.name + ": активна камера — " + facingLabel(p.facing), "ok");
            }
        }
        if (typeof msg.switching === "boolean") p.switching = msg.switching;
        if (msg.visibility) {
            if (p.visibility !== msg.visibility && msg.visibility === "hidden") {
                addLog("ВНИМАНИЕ: " + p.name + " свернул игру", "err");
            } else if (p.visibility !== msg.visibility && msg.visibility === "visible") {
                addLog(p.name + " вернулся в игру", "ok");
            }
            p.visibility = msg.visibility;
        }
        if (msg.error) {
            addLog(p.name + ": " + msg.error, "err");
        }
        p.lastSeen = Date.now();

        renderPlayersList();
        if (!state.localMode && state.selectedPid === p.pid) {
            selectPlayer(p.pid);
        }
    }

    function openRoom(roomName) {
        var room = cleanRoom(roomName);
        if (!room) {
            el.roomInput.focus();
            return;
        }

        state.room = room;
        el.roomInput.value = room;
        try { localStorage.setItem(STORAGE_ROOM_KEY, room); } catch (e) {}
        updatePlayerSimLink();

        if (state.peer) {
            try { state.peer.destroy(); } catch (e) {}
            state.peer = null;
        }

        state.players = {};
        state.selectedPid = null;
        state.roomConnected = false;
        renderPlayersList();

        if (!state.localMode) {
            el.video.srcObject = null;
            el.metaSource.textContent = "—";
            el.metaResolution.textContent = "—";
            setGlobalStatus("connecting", "Подключение к сигнальному серверу…");
            showOverlay("Подключение к комнате «" + room + "»…", "Устанавливаем защищённое соединение с сигнальным сервером WebRTC.");
        }

        if (typeof window.Peer !== "function") {
            setGlobalStatus("error", "Ошибка: не загружена библиотека PeerJS");
            showOverlay("Ошибка загрузки WebRTC", "Файл vendor/peerjs.min.js не загружен. Обновите страницу.");
            addLog("Библиотека PeerJS не найдена", "err");
            return;
        }

        var prefix = BASE_CFG.peerPrefix || "tf-";
        var judgeId = prefix + room + "-judge";
        var peerOpts = loadPeerOptions();
        addLog("Открываю судейскую комнату «" + room + "» (" + peerOpts.host + ")…");

        var peer = new window.Peer(judgeId, peerOpts);
        state.peer = peer;

        peer.on("open", function () {
            state.roomConnected = true;
            addLog("Комната «" + room + "» открыта. Ожидание игроков.", "ok");
            if (!state.localMode && !getActivePlayer()) {
                setGlobalStatus("waiting", "Ожидание потока игрока (комната «" + room + "»)");
                showOverlay(
                    "Ожидание потока с камеры игрока",
                    "Комната «" + room + "» активна. Как только игрок откроет игру и выдаст разрешения на камеру и микрофон, видеопоток появится автоматически."
                );
            }
            updateCameraControls();
        });

        peer.on("disconnected", function () {
            state.roomConnected = false;
            addLog("Потеряна связь с сигнальным сервером, переподключаюсь…", "err");
            if (!state.localMode) {
                setGlobalStatus("connecting", "Переподключение к сигнальному серверу…");
            }
            setTimeout(function () {
                if (state.peer === peer && !peer.destroyed && peer.disconnected) {
                    try { peer.reconnect(); } catch (e) {}
                }
            }, 2500);
        });

        peer.on("error", function (err) {
            var type = err && err.type ? err.type : "unknown";
            var msg = "Ошибка сети / сигнального сервера (" + type + ")";
            if (type === "unavailable-id") {
                msg = "Комната «" + room + "» уже открыта в другой вкладке судьи. Закройте дубликат или измените код комнаты.";
            } else if (type === "network" || type === "server-error" || type === "socket-error") {
                msg = "Нет связи с сигнальным сервером (" + peerOpts.host + "). Проверьте интернет или настройки сервера.";
            }
            addLog(msg, "err");
            if (!state.localMode) {
                setGlobalStatus("error", msg);
                showOverlay("Ошибка соединения", msg);
            }
        });

        peer.on("connection", function (conn) {
            var meta = conn.metadata || {};
            var pid = meta.pid || conn.peer;
            var p = ensurePlayerRecord(pid, meta);
            p.dataConn = conn;
            addLog("Игрок подключил канал управления: " + p.name);

            conn.on("open", function () {
                try { conn.send({ type: "request-status" }); } catch (e) {}
            });

            conn.on("data", function (data) {
                if (!data || typeof data !== "object") return;
                if (data.type === "hello" || data.type === "status" || data.type === "heartbeat") {
                    handlePlayerStatus(p, data);
                } else if (data.type === "bye") {
                    p.live = false;
                    addLog(p.name + " закрыл игру");
                    renderPlayersList();
                    if (!state.localMode && state.selectedPid === p.pid) {
                        selectPlayer(p.pid);
                    }
                }
            });

            conn.on("close", function () {
                if (p.dataConn === conn) {
                    p.dataConn = null;
                    p.live = false;
                    addLog("Канал управления закрыт: " + p.name, "err");
                    renderPlayersList();
                    if (!state.localMode && state.selectedPid === p.pid) {
                        setGlobalStatus("error", "Связь с игроком «" + p.name + "» прервана");
                        showOverlay("Трансляция прервана", "Соединение с устройством игрока «" + p.name + "» потеряно. Ожидаем автопереподключение…");
                        updateCameraControls();
                    }
                }
            });

            if (!state.localMode && !state.selectedPid) {
                selectPlayer(pid);
            } else {
                renderPlayersList();
                updateCameraControls();
            }
        });

        peer.on("call", function (call) {
            var meta = call.metadata || {};
            var pid = meta.pid || call.peer;
            var p = ensurePlayerRecord(pid, meta);
            if (p.mediaCall && p.mediaCall !== call) {
                try { p.mediaCall.close(); } catch (e) {}
            }
            p.mediaCall = call;

            // Отвечаем на входящий медиа-звонок (судья только принимает поток)
            call.answer();

            call.on("stream", function (remoteStream) {
                p.stream = remoteStream;
                p.live = true;
                p.switching = false;
                addLog("Поток запущен: " + p.name + " (" + facingLabel(p.facing) + ")", "ok");

                if (state.localMode) {
                    stopLocalCamera();
                }
                if (!state.selectedPid || state.selectedPid === pid || !state.players[state.selectedPid] || !state.players[state.selectedPid].live) {
                    selectPlayer(pid);
                } else {
                    renderPlayersList();
                }
            });

            call.on("close", function () {
                if (p.mediaCall === call) {
                    p.mediaCall = null;
                    p.live = false;
                    addLog("Медиапоток завершён: " + p.name, "err");
                    renderPlayersList();
                    if (!state.localMode && state.selectedPid === pid) {
                        setGlobalStatus("error", "Поток игрока «" + p.name + "» прерван");
                        showOverlay("Эфир прерван", "Видеопоток от «" + p.name + "» остановился. Ожидаем восстановление…");
                        updateCameraControls();
                    }
                }
            });

            call.on("error", function (err) {
                addLog("Ошибка медиапотока (" + p.name + "): " + (err && err.type ? err.type : "unknown"), "err");
            });
        });
    }

    /* ---- Переключение камеры (удалённо для игрока ИЛИ локально в тест-режиме) ---- */

    function requestCameraSwitch(targetFacing) {
        if (state.localMode) {
            var nextLocal = targetFacing === "toggle"
                ? (state.localFacing === "user" ? "environment" : "user")
                : targetFacing;
            startLocalCamera(nextLocal);
            return;
        }

        var p = getActivePlayer();
        if (!p || !p.dataConn || !p.dataConn.open) {
            addLog("Невозможно переключить камеру: нет активного канала управления с игроком", "err");
            return;
        }

        var nextFacing = targetFacing === "toggle"
            ? (p.facing === "user" ? "environment" : "user")
            : targetFacing;

        p.switching = true;
        setGlobalStatus("switching", "Переключаем камеру на " + facingLabel(nextFacing).toLowerCase() + "…");
        updateCameraControls();
        addLog("Отправлена команда переключения камеры → " + facingLabel(nextFacing) + " (" + p.name + ")");

        try {
            p.dataConn.send({ type: "switch-camera", facing: nextFacing });
        } catch (e) {
            p.switching = false;
            addLog("Ошибка отправки команды переключения камеры", "err");
            updateCameraControls();
            return;
        }

        // Таймаут безопасности, если игрок не ответил за 8 секунд
        setTimeout(function () {
            if (p.switching) {
                p.switching = false;
                if (!state.localMode && state.selectedPid === p.pid) {
                    selectPlayer(p.pid);
                }
            }
        }, 8000);
    }

    /* ---- Режим теста локальной камеры (прямо в браузере судьи) ---- */

    function stopLocalCamera() {
        if (state.localStream) {
            state.localStream.getTracks().forEach(function (t) {
                try { t.stop(); } catch (e) {}
            });
            state.localStream = null;
        }
        state.localMode = false;
        state.localSwitching = false;
        el.btnLocalTest.textContent = "Тест локальной камеры (это устройство)";
        el.btnLocalTest.classList.remove("btn-danger");
        if (state.selectedPid && state.players[state.selectedPid]) {
            selectPlayer(state.selectedPid);
        } else {
            el.video.srcObject = null;
            el.metaSource.textContent = "—";
            el.metaResolution.textContent = "—";
            if (state.roomConnected) {
                setGlobalStatus("waiting", "Ожидание потока игрока (комната «" + state.room + "»)");
                showOverlay(
                    "Ожидание потока с камеры игрока",
                    "Комната «" + state.room + "» открыта. Запустите APK-игру на устройстве игрока."
                );
            }
            updateCameraControls();
        }
    }

    async function startLocalCamera(facing) {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
            setGlobalStatus("error", "Ошибка доступа: браузер не поддерживает getUserMedia (нужен HTTPS)");
            addLog("getUserMedia недоступен в этом браузере", "err");
            return;
        }

        var target = facing === "environment" ? "environment" : "user";
        state.localSwitching = true;
        var prevDeviceId = null;

        if (state.localStream) {
            var oldTrack = state.localStream.getVideoTracks()[0];
            try {
                if (oldTrack && oldTrack.getSettings) prevDeviceId = oldTrack.getSettings().deviceId || null;
            } catch (e) {}
            state.localStream.getTracks().forEach(function (t) {
                try { t.stop(); } catch (e) {}
            });
            state.localStream = null;
        }

        setGlobalStatus("switching", "Запуск локальной камеры (" + facingLabel(target) + ")…");
        updateCameraControls();

        try {
            var stream = null;
            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: { exact: target }, width: { ideal: 1280 }, height: { ideal: 720 } },
                    audio: false
                });
            } catch (errExact) {
                if (errExact && (errExact.name === "NotAllowedError" || errExact.name === "PermissionDeniedError")) {
                    throw errExact;
                }
                var devices = await navigator.mediaDevices.enumerateDevices();
                var cams = devices.filter(function (d) { return d.kind === "videoinput"; });
                var wantBack = target === "environment";
                var picked = cams.find(function (c) {
                    var l = String(c.label || "").toLowerCase();
                    return wantBack ? /back|rear|environment|тыл/.test(l) : /front|user|selfie|фронт/.test(l);
                });
                if (!picked && prevDeviceId && cams.length > 1) {
                    picked = cams.find(function (c) { return c.deviceId !== prevDeviceId; });
                }
                if (picked && picked.deviceId) {
                    stream = await navigator.mediaDevices.getUserMedia({
                        video: { deviceId: { exact: picked.deviceId } },
                        audio: false
                    });
                } else {
                    stream = await navigator.mediaDevices.getUserMedia({
                        video: { facingMode: target },
                        audio: false
                    });
                }
            }

            state.localMode = true;
            state.localStream = stream;
            state.localFacing = target;
            state.localSwitching = false;

            el.video.muted = true;
            el.video.srcObject = stream;
            el.video.play().catch(function () {});
            hideOverlay();

            el.metaSource.textContent = "Локальная камера (тест)";
            el.visibilityAlert.classList.remove("visible");
            el.btnLocalTest.textContent = "Остановить тест локальной камеры";
            el.btnLocalTest.classList.add("btn-danger");

            setGlobalStatus("live", "Локальный тест камеры — " + facingLabel(target));
            addLog("Локальная камера активна: " + facingLabel(target), "ok");
            renderPlayersList();
            updateCameraControls();
        } catch (err) {
            state.localSwitching = false;
            var reason = err && err.name === "NotAllowedError"
                ? "Доступ к камере запрещён пользователем в браузере."
                : "Не удалось открыть камеру (" + (err && err.name ? err.name : "ошибка") + ").";
            setGlobalStatus("error", "Ошибка доступа к камере");
            showOverlay("Ошибка доступа к камере", reason);
            addLog(reason, "err");
            updateCameraControls();
        }
    }

    /* ---- Утилиты: разрешение видео, звук, скриншот, полноэкранный режим ---- */

    el.video.addEventListener("loadedmetadata", function () {
        if (el.video.videoWidth && el.video.videoHeight) {
            el.metaResolution.textContent = el.video.videoWidth + "×" + el.video.videoHeight;
        }
    });

    el.video.addEventListener("resize", function () {
        if (el.video.videoWidth && el.video.videoHeight) {
            el.metaResolution.textContent = el.video.videoWidth + "×" + el.video.videoHeight;
        }
    });

    el.btnCamFront.addEventListener("click", function () { requestCameraSwitch("user"); });
    el.btnCamRear.addEventListener("click", function () { requestCameraSwitch("environment"); });
    el.btnCamToggle.addEventListener("click", function () { requestCameraSwitch("toggle"); });

    el.btnAudioToggle.addEventListener("click", function () {
        if (state.localMode) return;
        el.video.muted = !el.video.muted;
        el.video.play().catch(function () {});
        updateCameraControls();
    });

    el.btnSnapshot.addEventListener("click", function () {
        if (!el.video.videoWidth || !el.video.videoHeight) return;
        var canvas = document.createElement("canvas");
        canvas.width = el.video.videoWidth;
        canvas.height = el.video.videoHeight;
        var ctx = canvas.getContext("2d");
        ctx.drawImage(el.video, 0, 0, canvas.width, canvas.height);
        var link = document.createElement("a");
        link.download = "turnir-snapshot-" + new Date().toISOString().replace(/[:.]/g, "-") + ".png";
        link.href = canvas.toDataURL("image/png");
        link.click();
        addLog("Сохранён снимок кадра трансляции", "ok");
    });

    el.btnFullscreen.addEventListener("click", function () {
        if (document.fullscreenElement) {
            document.exitFullscreen().catch(function () {});
        } else if (el.videoStage.requestFullscreen) {
            el.videoStage.requestFullscreen().catch(function () {});
        }
    });

    el.btnLocalTest.addEventListener("click", function () {
        if (state.localMode) {
            stopLocalCamera();
        } else {
            startLocalCamera("user");
        }
    });

    el.btnOverlayLocal.addEventListener("click", function () {
        startLocalCamera("user");
    });

    el.btnConnect.addEventListener("click", function () {
        openRoom(el.roomInput.value);
    });

    el.btnRetryRoom.addEventListener("click", function () {
        openRoom(el.roomInput.value);
    });

    el.roomInput.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
            openRoom(el.roomInput.value);
        }
    });

    el.btnSettingsToggle.addEventListener("click", function () {
        el.settingsForm.classList.toggle("open");
    });

    el.settingsForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var host = el.cfgHost.value.trim() || "0.peerjs.com";
        var port = Number(el.cfgPort.value) || 443;
        var path = el.cfgPath.value.trim() || "/";
        var extraIce = [];
        var rawTurn = el.cfgTurn.value.trim();
        if (rawTurn) {
            try {
                var parsed = JSON.parse(rawTurn);
                if (!Array.isArray(parsed)) throw new Error("Ожидается JSON-массив");
                extraIce = parsed;
            } catch (err) {
                addLog("Ошибка в JSON для ICE/TURN: " + err.message, "err");
                return;
            }
        }
        try {
            localStorage.setItem(STORAGE_SERVER_KEY, JSON.stringify({
                host: host,
                port: port,
                path: path,
                secure: port === 443 || host === "0.peerjs.com",
                extraIceServers: extraIce
            }));
        } catch (err) {}
        populateSettingsUi();
        el.settingsForm.classList.remove("open");
        addLog("Настройки сигнального сервера сохранены (" + host + ":" + port + ")", "ok");
        openRoom(el.roomInput.value);
    });

    el.btnResetSettings.addEventListener("click", function () {
        try { localStorage.removeItem(STORAGE_SERVER_KEY); } catch (e) {}
        populateSettingsUi();
        addLog("Сброшены настройки сервера по умолчанию");
        openRoom(el.roomInput.value);
    });

    el.btnClearLog.addEventListener("click", function () {
        el.eventLog.innerHTML = "";
    });

    /* ---- Автозапуск ---- */
    populateSettingsUi();
    var params = new URLSearchParams(window.location.search);
    var initialRoom = cleanRoom(params.get("room"))
        || cleanRoom(BASE_CFG.room)
        || cleanRoom((function () { try { return localStorage.getItem(STORAGE_ROOM_KEY); } catch (e) { return ""; } })())
        || "ntrhunter-turnir-2026";
    el.roomInput.value = initialRoom;
    updateCameraControls();
    openRoom(initialRoom);
})();

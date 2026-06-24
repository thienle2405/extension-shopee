// server.js
const WebSocket = require('ws');

// Khởi tạo server socket ở port 8080
const wss = new WebSocket.Server({ port: 8080 });

console.log('🚀 WebSocket Server đang chạy tại ws://localhost:8080');

wss.on('connection', function connection(ws) {
    console.log('✅ Có client kết nối (extension hoặc wscat/Postman)');

    // QUAN TRỌNG: thiếu handler 'error' này thì 1 lỗi socket sẽ làm CHẾT cả process
    ws.on('error', (err) => console.error('⚠️ Lỗi socket client:', err.message));

    // Lắng nghe message từ client
    ws.on('message', function incoming(raw) {
        let payload;
        try {
            payload = JSON.parse(raw.toString());
        } catch (e) {
            // Message không phải JSON (vd lỡ gõ lệnh shell vào prompt) -> bỏ qua, KHÔNG crash
            console.warn('⚠️ Bỏ qua message KHÔNG phải JSON:', raw.toString().slice(0, 80));
            return;
        }

        if (payload.url && !payload.data) {
            console.log(`\n📤 [LỆNH] Yêu cầu cào URL: ${payload.url}`);

            // Forward lệnh tới tất cả client KHÁC (chính là Chrome Extension)
            let forwarded = 0;
            wss.clients.forEach(function each(client) {
                if (client !== ws && client.readyState === WebSocket.OPEN) {
                    client.send(JSON.stringify(payload));
                    forwarded++;
                }
            });
            if (forwarded === 0) {
                console.warn('⚠️ Không có client nào để forward — EXTENSION CHƯA KẾT NỐI?');
            }
        } else if (payload.type === 'SUCCESS') {
            console.log(`\n🎉 [NHẬN DATA THÀNH CÔNG] TaskID: ${payload.taskId}`);
            console.log(`🔗 URL cào: ${payload.url}`);
            const data = payload.data ? String(payload.data) : '(rỗng)';
            console.log('📦 Data:', data.slice(0, 300) + '...\n');
        } else if (payload.type === 'ERROR') {
            console.log(`\n❌ [LỖI TỪ EXTENSION] TaskID: ${payload.taskId} | Lỗi: ${payload.message}\n`);
        }
    });
});

// Bắt lỗi cấp server (vd port 8080 đã bị chiếm) để báo rõ thay vì chết câm
wss.on('error', (err) => console.error('💥 Lỗi server:', err.message));

// background.js

const SOCKET_URL = 'ws://localhost:8080';
const TARGET_API_PATH = "affiliate.shopee.vn/api/v3/offer/product";

let socket;

// Hàm kết nối Socket
function connectSocket() {
    socket = new WebSocket(SOCKET_URL);

    socket.onopen = () => console.log('🟢 Đã kết nối với Socket Server');
    
    socket.onclose = () => {
        console.log('🔴 Mất kết nối Socket. Thử lại sau 5s...');
        setTimeout(connectSocket, 5000);
    };

    socket.onerror = (err) => console.log('❌ Lỗi Socket:', err);

    socket.onmessage = async (event) => {
        try {
            const payload = JSON.parse(event.data);
            if (payload.url) {
                console.log(`\n📥 Nhận lệnh cào data cho URL: ${payload.url}`);
                await handleScrapeTask(payload);
            }
        } catch (error) {
            console.error("Lỗi xử lý message từ socket:", error);
        }
    };
}

// Hàm bóc tách item_id từ URL Shopee
function extractItemId(shopeeUrl) {
    // Xử lý case: shopee.vn/product-name-i.<shop_id>.<item_id>
    const match1 = shopeeUrl.match(/i\.(\d+)\.(\d+)/);
    if (match1 && match1[2]) return match1[2];

    // Xử lý case: shopee.vn/product/<shop_id>/<item_id>
    const match2 = shopeeUrl.match(/\/product\/\d+\/(\d+)/);
    if (match2 && match2[1]) return match2[1];

    // Xử lý case có querystring item_id=...
    try {
        const urlObj = new URL(shopeeUrl);
        const itemId = urlObj.searchParams.get('item_id');
        if (itemId) return itemId;
    } catch (e) { /* ignore */ }

    return null;
}

// Logic chính: Bắt request
async function handleScrapeTask(payload) {
    const { taskId, url: originalUrl } = payload;
    const itemId = extractItemId(originalUrl);

    if (!itemId) {
        socket.send(JSON.stringify({ type: 'ERROR', taskId, message: "Không tìm thấy item_id trong URL" }));
        return;
    }

    console.log(`🎯 Bóc tách item_id thành công: ${itemId}`);
    const targetAffiliateUrl = `https://affiliate.shopee.vn/offer/product_offer/${itemId}`;

    // 1. Mở tab trắng (chạy ngầm, không active)
    const tab = await chrome.tabs.create({ url: "about:blank", active: false });
    const target = { tabId: tab.id };
    const pendingRequests = {};

    try {
        // 2. Attach Debugger
        await chrome.debugger.attach(target, "1.3");
        await chrome.debugger.sendCommand(target, "Network.enable");

        // 3. Lắng nghe Network
        chrome.debugger.onEvent.addListener(async function networkListener(source, method, params) {
            if (source.tabId !== tab.id) return;

            // Bắt Header của API Affiliate
            if (method === "Network.responseReceived") {
                if ((params.type === "XHR" || params.type === "Fetch") && params.response.url.includes(TARGET_API_PATH)) {
                    pendingRequests[params.requestId] = params.response.url;
                }
            }

            // Bắt Body khi tải xong
            if (method === "Network.loadingFinished") {
                const reqId = params.requestId;
                
                if (pendingRequests[reqId]) {
                    const matchedUrl = pendingRequests[reqId];
                    try {
                        const response = await chrome.debugger.sendCommand(
                            target,
                            "Network.getResponseBody",
                            { requestId: reqId }
                        );

                        // BẮN DATA VỀ SERVER SOCKET
                        socket.send(JSON.stringify({
                            type: 'SUCCESS',
                            taskId: taskId,
                            url: matchedUrl,
                            data: response.body
                        }));

                        console.log(`✅ Đã gửi data của task ${taskId} về Server!`);

                    } catch (err) {
                        socket.send(JSON.stringify({ type: 'ERROR', taskId, message: `Lỗi get body: ${err.message}` }));
                    }

                    // Dọn dẹp & Đóng tab
                    delete pendingRequests[reqId];
                    cleanupTab(tab.id, target);
                }
            }
        });

        // 4. Bắt đầu điều hướng sang trang Affiliate
        console.log(`🚀 Đang chuyển hướng sang: ${targetAffiliateUrl}`);
        await chrome.tabs.update(tab.id, { url: targetAffiliateUrl });

        // Tự động timeout sau 20s nếu trang lỗi/không gọi API
        setTimeout(() => {
            // Kiểm tra xem tab còn tồn tại không, nếu còn thì báo timeout
            chrome.tabs.get(tab.id).then(() => {
                socket.send(JSON.stringify({ type: 'ERROR', taskId, message: "Timeout: Không bắt được API sau 20s" }));
                cleanupTab(tab.id, target);
            }).catch(() => { /* Tab đã đóng thành công trước đó */ });
        }, 20000);

    } catch (error) {
        socket.send(JSON.stringify({ type: 'ERROR', taskId, message: error.message }));
        chrome.tabs.remove(tab.id).catch(() => {});
    }
}

// Hàm hỗ trợ dọn dẹp tab để giải phóng RAM
function cleanupTab(tabId, target) {
    try {
        chrome.debugger.detach(target);
    } catch (e) {}
    try {
        chrome.tabs.remove(tabId);
    } catch (e) {}
    console.log(`🧹 Đã dọn dẹp và đóng tab ID: ${tabId}`);
}

// Khởi chạy Socket khi Extension bắt đầu
connectSocket();
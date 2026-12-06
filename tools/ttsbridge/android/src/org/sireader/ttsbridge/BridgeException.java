package org.sireader.ttsbridge;

/** 桥接层统一的失败类型，携带 HTTP 状态码与错误码。 */
class BridgeException extends Exception {
    final int status;
    final String code;
    final String detail;
    final int retryAfter;

    BridgeException(int status, String code, String message) { this(status, code, message, null, 0); }

    BridgeException(int status, String code, String message, String detail) { this(status, code, message, detail, 0); }

    BridgeException(int status, String code, String message, String detail, int retryAfter) {
        super(message == null ? code : message);
        this.status = status;
        this.code = code;
        this.detail = detail;
        this.retryAfter = retryAfter;
    }
}

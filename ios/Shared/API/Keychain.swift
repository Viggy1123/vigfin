import Foundation
import Security

/// Sign-in secrets live in the keychain, not in the app's settings file.
enum Keychain {
    private static func query(_ key: String) -> [CFString: Any] {
        [kSecClass: kSecClassGenericPassword, kSecAttrService: "vigfin", kSecAttrAccount: key]
    }

    static func set(_ data: Data?, for key: String) {
        SecItemDelete(query(key) as CFDictionary)
        guard let data else { return }
        var q = query(key)
        q[kSecValueData] = data
        // downloads finish while the phone is locked, so it has to be readable then too
        q[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(q as CFDictionary, nil)
    }

    static func get(_ key: String) -> Data? {
        var q = query(key)
        q[kSecReturnData] = true
        var out: AnyObject?
        return SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess ? out as? Data : nil
    }
}

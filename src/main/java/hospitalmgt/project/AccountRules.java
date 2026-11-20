package hospitalmgt.project;

import java.nio.charset.StandardCharsets;
import java.util.regex.Pattern;

public final class AccountRules {

    public static final int MIN_PASSWORD_LENGTH = 8;
    public static final int MAX_PASSWORD_LENGTH = 64;
    // BCrypt only uses the first 72 bytes of a password, so never accept more than that
    private static final int MAX_PASSWORD_BYTES = 72;

    private static final Pattern USERNAME = Pattern.compile("^[A-Za-z0-9._-]{3,30}$");
    private static final Pattern EMAIL = Pattern.compile("^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$");

    private AccountRules() {
    }

    public static String cleanUsername(String raw) {
        String username = raw == null ? "" : raw.trim();
        if (!USERNAME.matcher(username).matches()) {
            throw new ApiException(400,
                    "Username must be 3 to 30 characters: letters, numbers, dots, dashes or underscores.");
        }
        return username;
    }

    public static String cleanEmail(String raw) {
        String email = raw == null ? "" : raw.trim().toLowerCase();
        if (email.length() > 254 || !EMAIL.matcher(email).matches()) {
            throw new ApiException(400, "Enter a valid email address.");
        }
        return email;
    }

    // Used for signup, change password and reset password.
    // Keep this in step with src/passwordRules.js on the frontend.
    public static void checkPassword(String password) {
        if (password == null || password.isEmpty()) {
            throw new ApiException(400, "Enter a password.");
        }
        if (password.length() < MIN_PASSWORD_LENGTH) {
            throw new ApiException(400, "Use at least " + MIN_PASSWORD_LENGTH + " characters.");
        }
        if (password.length() > MAX_PASSWORD_LENGTH
                || password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
            throw new ApiException(400, "Use no more than " + MAX_PASSWORD_LENGTH + " characters.");
        }

        boolean hasLetter = false;
        boolean hasDigit = false;
        for (int i = 0; i < password.length(); i++) {
            char c = password.charAt(i);
            if (Character.isLetter(c)) {
                hasLetter = true;
            } else if (c >= '0' && c <= '9') {
                hasDigit = true;
            }
        }
        if (!hasLetter) {
            throw new ApiException(400, "Include at least one letter.");
        }
        if (!hasDigit) {
            throw new ApiException(400, "Include at least one number.");
        }
    }
}
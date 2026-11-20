package hospitalmgt.project;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * Makes the random temporary passwords that staff hand to a patient.
 * Look-alike characters (0/O, 1/l/I) are left out so a password can be read out
 * or copied from paper without mistakes. Every password has letters and digits,
 * so it always passes AccountRules.checkPassword.
 */
public final class PasswordGenerator {

    private static final String LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
    private static final String DIGITS = "23456789";
    private static final String ALL = LETTERS + DIGITS;
    private static final int LENGTH = 10;
    private static final SecureRandom RANDOM = new SecureRandom();

    private PasswordGenerator() {
    }

    public static String temporaryPassword() {
        List<Character> chars = new ArrayList<>();
        for (int i = 0; i < 3; i++) chars.add(pick(LETTERS));
        for (int i = 0; i < 3; i++) chars.add(pick(DIGITS));
        while (chars.size() < LENGTH) chars.add(pick(ALL));
        Collections.shuffle(chars, RANDOM);

        StringBuilder password = new StringBuilder();
        for (char c : chars) password.append(c);
        return password.toString();
    }

    private static char pick(String from) {
        return from.charAt(RANDOM.nextInt(from.length()));
    }
}
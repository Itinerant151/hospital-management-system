package hospitalmgt.project;

import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeParseException;

/**
 * Date rules for the whole hospital. "Today" and "now" always mean Lagos time, because the
 * server may run on UTC while the dates people pick are Lagos dates.
 * Keep this in step with src/dates.js on the frontend.
 */
public final class DateRules {

    public static final ZoneId HOSPITAL_ZONE = ZoneId.of("Africa/Lagos");
    private static final int MAX_AGE_YEARS = 130;

    private DateRules() {
    }

    public static LocalDate today() {
        return LocalDate.now(HOSPITAL_ZONE);
    }

    public static LocalDateTime now() {
        return LocalDateTime.now(HOSPITAL_ZONE);
    }

    public static LocalDate parseDate(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return LocalDate.parse(value.trim());
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    public static LocalTime parseTime(String value) {
        if (value == null || value.isBlank()) return null;
        try {
            return LocalTime.parse(value.trim());
        } catch (DateTimeParseException e) {
            return null;
        }
    }

    // A date ("yyyy-MM-dd") and an optional time ("HH:mm") must not be in the past
    public static void requireNotInPast(String date, String time) {
        LocalDate day = parseDate(date);
        if (day == null) {
            throw new ApiException(400, "Enter a valid date.");
        }
        if (day.isBefore(today())) {
            throw new ApiException(400, "You can't pick a date that has already passed. Choose today or a later date.");
        }
        if (day.equals(today()) && time != null && !time.isBlank()) {
            LocalTime slot = parseTime(time);
            if (slot == null) {
                throw new ApiException(400, "Enter a valid time.");
            }
            if (slot.isBefore(now().toLocalTime())) {
                throw new ApiException(400, "That time has already passed today. Choose a later time or another day.");
            }
        }
    }

    // Same rule for a combined value such as "2026-11-17T10:00"
    public static void requireNotInPast(String dateTime) {
        if (dateTime == null || dateTime.length() < 16 || dateTime.charAt(10) != 'T') {
            throw new ApiException(400, "Enter a valid date and time.");
        }
        requireNotInPast(dateTime.substring(0, 10), dateTime.substring(11, 16));
    }

    // Date of birth is the opposite rule: today or earlier. Blank is allowed (the field is optional).
    public static void requireValidBirthDate(String value) {
        if (value == null || value.isBlank()) return;
        LocalDate date = parseDate(value);
        if (date == null) {
            throw new ApiException(400, "Enter a valid date of birth.");
        }
        if (date.isAfter(today())) {
            throw new ApiException(400, "Date of birth can't be in the future.");
        }
        if (date.isBefore(today().minusYears(MAX_AGE_YEARS))) {
            throw new ApiException(400, "Check the date of birth. It is more than " + MAX_AGE_YEARS + " years ago.");
        }
    }
}
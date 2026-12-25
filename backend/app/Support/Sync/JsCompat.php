<?php

namespace App\Support\Sync;

/**
 * Small helpers that reproduce the JavaScript semantics of the previous implementation
 * (Number(), Math.round(), the text cleaners), so old and new validation accept and reject the same input.
 * Verified against the Node implementation by tests/Feature/Domains/Sync/LegacyContractTest.php.
 */
final class JsCompat
{
    /**
     * JavaScript truthiness: false for null, false, 0, NaN and '', true for everything else (including '0' and []).
     */
    public static function truthy(mixed $value): bool
    {
        if ($value === null || $value === false || $value === '' || $value === 0) {
            return false;
        }

        return ! (is_float($value) && ($value === 0.0 || is_nan($value)));
    }

    /**
     * JavaScript Number(value): null/false/'' -> 0, true -> 1, numeric strings -> number, anything else -> NAN.
     */
    public static function number(mixed $value): float
    {
        if ($value === null || $value === false) {
            return 0.0;
        }
        if ($value === true) {
            return 1.0;
        }
        if (is_int($value) || is_float($value)) {
            return (float) $value;
        }
        if (is_string($value)) {
            $trimmed = trim($value);

            return $trimmed === '' ? 0.0 : (is_numeric($trimmed) ? (float) $trimmed : NAN);
        }

        return NAN;
    }

    /**
     * Number.isInteger(value): no coercion, so the string '3' is not an integer.
     */
    public static function isInteger(mixed $value): bool
    {
        return is_int($value) || (is_float($value) && is_finite($value) && floor($value) === $value);
    }

    /**
     * Math.round(Number(value)) as an int, or null when the value is not a finite number or too large to be exact.
     */
    public static function roundedInt(mixed $value): ?int
    {
        $number = self::number($value);
        if (! is_finite($number) || abs($number) >= 9.0e15) {
            return null;
        }

        return (int) floor($number + 0.5);
    }

    /**
     * Number.isInteger(Number(value)) as an int, or null when it is not a whole number.
     */
    public static function wholeNumber(mixed $value): ?int
    {
        $number = self::number($value);

        return is_finite($number) && floor($number) === $number && abs($number) < 9.0e15 ? (int) $number : null;
    }

    /**
     * Single-line text: control characters and whitespace runs become one space, trimmed, cut at $max characters.
     * (JavaScript cuts at UTF-16 units, this at code points: only differs when cutting through an emoji.)
     */
    public static function text(mixed $value, int $max): string
    {
        $string = self::string($value);
        $string = (string) preg_replace('/[\x{0}-\x{1f}\x{7f}-\x{9f}]/u', ' ', $string);
        $string = (string) preg_replace('/[\s\x{FEFF}]+/u', ' ', $string);
        $string = (string) preg_replace('/^[\s\x{FEFF}]+|[\s\x{FEFF}]+$/u', '', $string);

        return mb_substr($string, 0, $max);
    }

    /**
     * Multi-line text (notes): line breaks and tabs stay, other control characters go.
     */
    public static function multiline(mixed $value, int $max): string
    {
        $string = self::string($value);
        $string = (string) preg_replace('/\r\n?/', "\n", $string);
        $string = (string) preg_replace('/[\x{0}-\x{8}\x{b}-\x{1f}\x{7f}-\x{9f}]/u', '', $string);
        $string = (string) preg_replace('/^[\s\x{FEFF}]+|[\s\x{FEFF}]+$/u', '', $string);

        return mb_substr($string, 0, $max);
    }

    /**
     * 'YYYY-MM-DD' naming a real calendar day.
     */
    public static function isDate(mixed $value): bool
    {
        if (! is_string($value) || preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $value, $parts) !== 1) {
            return false;
        }

        return checkdate((int) $parts[2], (int) $parts[3], (int) $parts[1]);
    }

    /**
     * String(value) for the scalar values a client can send; arrays and objects become ''.
     */
    private static function string(mixed $value): string
    {
        if ($value === null || is_array($value)) {
            return '';
        }
        if (is_bool($value)) {
            return $value ? 'true' : 'false';
        }
        if (is_float($value) && floor($value) === $value && abs($value) < 1.0e15) {
            return (string) (int) $value;
        }

        return is_scalar($value) ? (string) $value : '';
    }
}

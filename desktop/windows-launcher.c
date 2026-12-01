#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0A00
#include <windows.h>
#include <jni.h>
#include <stdio.h>
#include <stdlib.h>
#include <wchar.h>

/* The pinned JDK's JLI_Launch export is also used by jpackage. */
typedef int (JNICALL *JliLaunch)(int, char **, int, const char **,
    int, const char **, const char *, const char *, const char *, const char *,
    jboolean, jboolean, jboolean, jint);

/* The launcher lives at omr/bin/scorecraft-omr.exe, outside the vendor JDK. */
#define PATH_CAPACITY 32768
static wchar_t root[PATH_CAPACITY];
static wchar_t target[PATH_CAPACITY];

static int fail(const char *reason, DWORD code) {
    fprintf(stderr, "scorecraft-omr: %s (Windows error %lu)\n", reason, (unsigned long)code);
    return 1;
}

static BOOL bundled_path(const wchar_t *suffix) {
    return wcscpy_s(target, PATH_CAPACITY, root) == 0 &&
        wcscat_s(target, PATH_CAPACITY, suffix) == 0;
}

static BOOL plain_entry(const wchar_t *suffix, BOOL directory) {
    if (!bundled_path(suffix)) return FALSE;
    DWORD info = GetFileAttributesW(target);
    return info != INVALID_FILE_ATTRIBUTES && !(info & FILE_ATTRIBUTE_REPARSE_POINT) &&
        !!(info & FILE_ATTRIBUTE_DIRECTORY) == directory;
}

static char *utf8(const wchar_t *input) {
    int size = WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, input, -1, NULL, 0, NULL, NULL);
    if (!size) return NULL;
    char *result = malloc((size_t)size);
    if (result && !WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, input, -1, result, size, NULL, NULL)) {
        free(result);
        return NULL;
    }
    return result;
}

int wmain(int argc, wchar_t **argv) {
    /* Windows 10 version 1903 and later honors the embedded activeCodePage. */
    if (GetACP() != CP_UTF8) return fail("UTF-8 process code page unavailable; update Windows", ERROR_NOT_SUPPORTED);

    DWORD size = GetModuleFileNameW(NULL, root, PATH_CAPACITY);
    if (!size || size >= PATH_CAPACITY) return fail("locate bundled recognizer", GetLastError());
    wchar_t *separator = wcsrchr(root, L'\\');
    if (!separator || _wcsicmp(separator + 1, L"scorecraft-omr.exe") != 0) {
        return fail("unexpected launcher name", ERROR_BAD_PATHNAME);
    }
    *separator = L'\0';
    separator = wcsrchr(root, L'\\');
    if (!separator || _wcsicmp(separator + 1, L"bin") != 0) {
        return fail("unexpected launcher directory", ERROR_BAD_PATHNAME);
    }
    *separator = L'\0';

    /* JLI first checks for a JDK next to the EXE, then locates its own DLL's
       JDK. Refuse an ambiguous layout instead of selecting an alternate JDK. */
    if (!bundled_path(L"\\bin\\java.dll")) return fail("bundled root path too long", ERROR_FILENAME_EXCED_RANGE);
    if (GetFileAttributesW(target) != INVALID_FILE_ATTRIBUTES || GetLastError() != ERROR_FILE_NOT_FOUND) {
        return fail("unexpected Java library beside launcher", ERROR_BAD_PATHNAME);
    }
    if (!plain_entry(L"\\java", TRUE) || !plain_entry(L"\\java\\bin", TRUE) ||
        !plain_entry(L"\\java\\bin\\server", TRUE) || !plain_entry(L"\\java\\lib", TRUE) ||
        !plain_entry(L"\\java\\lib\\jvm.cfg", FALSE) || !plain_entry(L"\\java\\bin\\java.dll", FALSE) ||
        !plain_entry(L"\\java\\bin\\server\\jvm.dll", FALSE) || !plain_entry(L"\\java\\bin\\jli.dll", FALSE)) {
        return fail("bundled Java files missing or redirected", ERROR_BAD_PATHNAME);
    }

    /* Never let the scratch/profile working directory or inherited PATH
       participate in DLL search. Use only System32 and the pinned JDK bin. */
    if (!SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32 | LOAD_LIBRARY_SEARCH_USER_DIRS)) {
        return fail("restrict Java DLL search", GetLastError());
    }
    if (!bundled_path(L"\\java\\bin") || !AddDllDirectory(target)) {
        return fail("register bundled Java DLL directory", GetLastError());
    }
    if (!bundled_path(L"\\java\\bin\\jli.dll")) return fail("bundled JLI path too long", ERROR_FILENAME_EXCED_RANGE);
    HMODULE jli = LoadLibraryExW(target, NULL, LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!jli) return fail("load bundled JLI", GetLastError());
    JliLaunch launch = (JliLaunch)GetProcAddress(jli, "JLI_Launch");
    if (!launch) return fail("resolve bundled JLI_Launch", GetLastError());

    /* ScoreCraft passes an explicit classpath and individual arguments. No
       native shell, @argsfile expansion, or platform wildcard expansion. */
    char **arguments = calloc((size_t)argc + 1, sizeof(*arguments));
    if (!arguments) return fail("allocate UTF-8 arguments", ERROR_OUTOFMEMORY);
    for (int i = 0; i < argc; i++) {
        arguments[i] = utf8(argv[i]);
        if (!arguments[i]) return fail("convert Windows arguments to UTF-8", ERROR_NO_UNICODE_TRANSLATION);
    }
    return launch(argc, arguments, 0, NULL, 0, NULL, "", "", "scorecraft-omr", "java",
        JNI_FALSE, JNI_FALSE, JNI_FALSE, 0);
}

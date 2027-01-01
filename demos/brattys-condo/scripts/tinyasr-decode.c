// The launcher validates WAV input and handles JSON. The decoder only reads
// mono signed 16-bit little-endian PCM and emits TinyASR's timed word arrays.
#include "tinyasr.h"
#include <stdio.h>

enum { MAX_SAMPLES = 15 * 16000 };

int main(int argc, char **argv) {
    if (argc != 3) return 2;
    static unsigned char input[MAX_SAMPLES * 2 + 1];
    static float pcm[MAX_SAMPLES];
    size_t bytes = fread(input, 1, sizeof input, stdin);
    if (ferror(stdin) || !bytes || bytes % 2 != 0) return 2;
    size_t samples = bytes / 2;
    for (size_t i = 0; i < samples; ++i) {
        int value = input[2 * i] + 256 * input[2 * i + 1];
        if (value >= 32768) value -= 65536;
        pcm[i] = value / 32768.0f;
    }

    char error[512];
    tinyasr_models *models = tinyasr_load_file(argv[1], argv[2], error, sizeof error);
    if (!models) {
        fprintf(stderr, "%s\n", error);
        return 1;
    }
    tinyasr_set_threads(models, 2);
    tinyasr_file *file = tinyasr_file_new(models, "en", 4, error, sizeof error);
    if (!file) {
        fprintf(stderr, "%s\n", error);
        tinyasr_free(models);
        return 1;
    }
    tinyasr_file_push(file, pcm, samples);
    tinyasr_file_finish(file);
    const char *words;
    while ((words = tinyasr_file_next(file)) != NULL) puts(words);
    tinyasr_file_free(file);
    tinyasr_free(models);
    return ferror(stdout) ? 1 : 0;
}

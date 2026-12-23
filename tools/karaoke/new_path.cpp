// CTC-выравнивание строк: буквы строки идут подряд, между строками любой звук.
// Каждая буква может прозвучать только в своём окне [lo, hi] кадров.
#include <algorithm>
#include <vector>
extern "C" float align_lines(int n, int m, const float* logp, const int* labels, const int* first,
                             const int* lo, const int* hi, float star, int* times) {
    // Состояния: 2j = промежуток перед буквой j, 2j+1 = буква j, 2m = хвост
    const float NO = -1e30f;
    const int S = 2 * m + 1;
    std::vector<float> prev(S, NO), cur(S);
    std::vector<unsigned char> back((size_t)n * S);
    prev[0] = 0;
    for (int t = 0; t < n; ++t) {
        const float* p = logp + (size_t)t * 31;
        auto row = back.data() + (size_t)t * S;
        for (int s = 0; s < S; ++s) {
            float best = prev[s];
            int from = 0;
            if (s && prev[s - 1] > best) best = prev[s - 1], from = 1;
            float emit;
            if (s & 1) {
                int j = s / 2;
                if (j && !first[j] && labels[j] != labels[j - 1] && prev[s - 2] > best) best = prev[s - 2], from = 2;
                emit = t < lo[j] || t > hi[j] ? NO : p[labels[j]];
            } else {
                int j = s / 2;
                emit = j == m || first[j] ? star : p[0];
            }
            cur[s] = best <= NO / 2 || emit <= NO / 2 ? NO : best + emit;
            row[s] = from;
        }
        prev.swap(cur);
    }
    int s = prev[S - 1] >= prev[S - 2] ? S - 1 : S - 2;
    float score = prev[s];
    if (score <= NO / 2) return NO;
    for (int t = n - 1; t >= 0; --t) {
        if (s & 1) times[s / 2] = t;  // останется первый кадр буквы
        s -= back[(size_t)t * S + s];
    }
    return score;
}

// Monotonic character alignment. Silence and untranscribed dialogue are free;
// skipping a letter costs less than matching it to an implausible frame.
#include <vector>
#include <algorithm>
extern "C" void align_path(int n,int m,const float* logp,const int* labels,int* times) {
    std::vector<float> prev(m+1),cur(m+1);
    std::vector<unsigned char> trace((size_t)n*(m+1));
    for(int j=1;j<=m;++j) prev[j]=prev[j-1]-1.5f;
    for(int t=0;t<n;++t) {
        auto row=trace.data()+(size_t)t*(m+1);
        for(int j=1;j<=m;++j) {
            float emit=prev[j-1]+3.0f+logp[t*31+labels[j-1]];
            float skip=cur[j-1]-1.5f;
            cur[j]=std::max({emit,skip,prev[j]});
            row[j]=cur[j]==prev[j]?0:cur[j]==emit?1:2;
        }
        prev.swap(cur);
    }
    for(int i=n-1,j=m;i>=0&&j>0;) {
        auto op=trace[(size_t)i*(m+1)+j];
        if(op==1)times[j-1]=i;
        if(op)--j;
        if(op!=2)--i;
    }
}

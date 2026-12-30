// Still pictures for the cards on All printers. Built by make.mjs. Linear-light, CPU-only.
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include <math.h>
#include <pthread.h>
#include <unistd.h>
#ifdef __APPLE__
#include <pthread/qos.h>
#endif
#include <stdatomic.h>


#define PI 3.14159265359f
#define TAU (PI*2)
#define FAR 1e20f
#define WIDTH 352
#define HEIGHT 272
#define COUNT (WIDTH*HEIGHT)
#define CX 88.0f
static const float baseline=103;
#define CY baseline
#define V(x,y,z) ((Vec){(x),(y),(z)})
#define WHITE V(1,1,1)
#define ZERO V(0,0,0)
#define NELEMS(a) (int)(sizeof(a)/sizeof(*(a)))
typedef float Vec __attribute__((ext_vector_type(3)));
static inline float dot(Vec a,Vec b) {return a.x*b.x+a.y*b.y+a.z*b.z;}
static inline Vec cross(Vec a,Vec b) {return a.yzx*b.zxy-a.zxy*b.yzx;}
static inline float norm(Vec a) {return sqrtf(dot(a,a));}
static inline Vec unit(Vec a) {return a*(1.f/fmaxf(norm(a),1.e-12f));}
static inline Vec vmin(Vec a,Vec b) {return __builtin_elementwise_min(a,b);}
static inline Vec vmax(Vec a,Vec b) {return __builtin_elementwise_max(a,b);}
static inline float clamp(float x,float l,float h){return fminf(h,fmaxf(x,l));}
static inline float sat(float x){return clamp(x,0,1);}
static inline float mix(float a,float b,float x){return a+(b-a)*x;}
static inline Vec lerp(Vec a,Vec b,float x){return a+(b-a)*x;}
static inline float smooth(float a,float b,float x){float t=sat((x-a)/(b-a));return t*t*(3-2*t);}
static inline Vec rz(Vec v,float a){return V(v.x*cosf(a)-v.y*sinf(a),v.x*sinf(a)+v.y*cosf(a),v.z);}
static inline Vec ry(Vec v,float a){return V(v.x*cosf(a)+v.z*sinf(a),v.y,v.z*cosf(a)-v.x*sinf(a));}
static inline Vec rx(Vec v,float a){return V(v.x,v.y*cosf(a)-v.z*sinf(a),v.y*sinf(a)+v.z*cosf(a));}
static Vec eye,up; // parallel projection, elevation shared across all scenes
static inline Vec screen(Vec point){return V(CX+point.x,CY-dot(point,up),dot(point,eye));}
static inline Vec world(float x,float y){return V(x-CX,0,0)+up*(CY-y);}
static float ground,turn;
static int scene,frameNo;
enum Scene {BRACKET,RABBIT,VASE,DECK,MESHED};
static const char *const names[]={"bracket","rabbit","vase","plate","mesh"};
static const int frames[]={24,24,16,1,1};

enum Finish {
    JADE, CHALK, PUPIL, PEARL, MESH, LIP, PLATE, CORE, WIRE
};
typedef struct {Vec p,e,f; Vec n,nu,nv; int mat;} Tri;
static Tri *triangles;
static int ntri,cap;
static void triangle(Vec a,Vec b,Vec c,Vec na,Vec nb,Vec nc,int mat){
    if(norm(cross(b-a,c-a))<1.e-7f)return;
    if(ntri==cap){
        cap=cap?cap*2:2048;
        triangles=realloc(triangles,(size_t)cap*sizeof(*triangles));
        if(!triangles)abort();
    }
    triangles[ntri++]=(Tri){a,b-a,c-a,na,nb-na,nc-na,mat};
}
static void tri(Vec a,Vec b,Vec c,int mat){
    Vec n=unit(cross(b-a,c-a));triangle(a,b,c,n,n,n,mat);
}
static void quad(Vec a,Vec b,Vec c,Vec d,int mat){tri(a,b,c,mat);tri(a,c,d,mat);}

// Connect sampled sections with smooth vertex normals. Sharp interfaces
// (e.g. a chamfer and a flat face) get separate patches.
static void sheet(int m,int n,Vec points[n][m],int wrap,int mat){
    Vec (*ns)[m]=malloc((size_t)n*m*sizeof(Vec));
    for(int j=0;j<n;j++)for(int i=0;i<m;i++){
        int a=i>0?i-1:wrap?m-1:i, b=i<m-1?i+1:wrap?0:i;
        int c=j>0?j-1:j, d=j<n-1?j+1:j;
        ns[j][i]=unit(cross(points[j][b]-points[j][a],points[d][i]-points[c][i]));
    }
    for(int j=0;j<n-1;j++)for(int i=0;i<m-!wrap;i++){
        int k=(i+1)%m;
        triangle(points[j][i],points[j][k],points[j+1][k],ns[j][i],ns[j][k],ns[j+1][k],mat);
        triangle(points[j][i],points[j+1][k],points[j+1][i],ns[j][i],ns[j+1][k],ns[j+1][i],mat);
    }
    free(ns);
}
// A broad high softbox, an edge strip at back right and a front bounce card.
// Sample each source in solid angle. Radiances include the lamp's area.
typedef struct {Vec dir,u,v,energy;} Softbox;
static Softbox lamps[3];
static Softbox lamp(Vec axis,float w,float h,Vec energy){
    Vec d=unit(axis),x=unit(cross(d,V(0,0,1)));
    return (Softbox){d,x*w,cross(d,x)*h,energy};
}
static void studio(void){
    const float a=26*PI/180;
    up=V(0,sinf(a),cosf(a));eye=V(0,-cosf(a),sinf(a));ground=0;
    lamps[0]=lamp(V(-1.04f,-.78f,1.45f),.96f,.83f,V(1.6f,1.6f,1.55f));
    lamps[1]=lamp(V(.91f,1.28f,.72f),.34f,1.26f,V(.92f,1.14f,1.22f));
    lamps[2]=lamp(V(.29f,-.92f,.22f),1.31f,.58f,V(.111f,.149f,.167f));
}
typedef struct {Vec albedo,light;float alpha,f0,spacing,bump;} Surface;
static inline Surface material(int type,Vec p){
    Surface m={V(.047f,.495f,.456f),ZERO,.174f,.045f,1.10f,.108f};
    switch(type){
    case JADE: m.alpha=.131f;m.f0=.088f;break;
    case CHALK: m.albedo=V(.705f,.733f,.712f);m.alpha=.22f;m.spacing=.97f;break;
    case PUPIL: m.albedo=V(.008f,.009f,.013f);m.alpha=.12f;m.bump=0;m.f0=.09f;break;
    case PEARL: m.albedo=V(.162f,.234f,.267f);m.alpha=.19f;m.f0=.082f;break;
    case MESH: m.albedo=V(.026f,.095f,.108f);m.bump=0;break;
    case LIP: m.light=V(.055f,.346f,.309f);m.albedo=ZERO;m.bump=0;break;
    case PLATE: m.albedo=V(.027f,.042f,.045f);m.alpha=.3f;m.f0=.026f;m.bump=0;break;
    case CORE: m.albedo=V(.011f,.095f,.106f);m.bump=0;break;
    case WIRE: m.light=V(.084f,.41f,.383f);m.bump=0;m.albedo=V(.04f,.29f,.3f);break;
    }
    return m;
}
// GGX reflection with Schlick Fresnel on a pigmented dielectric.
static inline float specular(float rough,float f0,Vec n,Vec v,Vec l,float nl){
    Vec h=unit(l+v);
    float nv=fmaxf(.002f,dot(n,v)),nh=sat(dot(n,h));
    float a2=rough*rough,u=1-sat(dot(v,h));
    float D=1+nh*nh*(a2-1);
    float G=.5f/(nl*sqrtf(nv*nv*(1-a2)+a2)+nv*sqrtf(nl*nl*(1-a2)+a2));
    return a2*G*(f0+(1-f0)*u*u*u*u*u)/(D*D);
}

// Project the same geometry for the camera and for samples across the
// softbox. Depth maps are shared by surface shading and the floor receiver.
enum {RES=336, NS=3, RAYS=56, SS=NS*NS};
typedef struct {Vec d,u,v,energy; float z[RES*RES]; int type;} Light;
typedef struct {float z; int id; float u,v;} Hit;
static Light lights[RAYS];
static Hit seen[COUNT*SS];
static int nlights;
typedef struct {Vec rgb; float alpha,shade,ink;} Pixel;
static Pixel frame[COUNT];
static atomic_int job;
static int projectShadows;

static void projections(void){
    int full=!frameNo || scene==BRACKET;
    const int samples[]={full?20:10,full?10:4,full?4:2,full?22:8};
    nlights=0;
    for(int type=0;type<4;type++){
        int n=samples[type];
        for(int i=0;i<n;i++){
            float u=(i+.5f)/n, v=fmodf(i*.618034f+.17f,1);
            Vec d;
            Light *l=lights+nlights++;
            if(type==3){
                float z=.12f+.88f*u;
                d=V(sqrtf(1-z*z)*cosf(TAU*v),sqrtf(1-z*z)*sinf(TAU*v),z);
                l->energy=WHITE*(2.f/n);
            }else{
                Softbox box=lamps[type];
                d=unit(box.dir+box.u*(u-.5f)+box.v*(v-.5f));
                l->energy=box.energy/n;
            }
            l->d=d;
            l->u=unit(cross(d,V(0,0,1)))*2;
            l->v=cross(d,l->u);
            l->type=type;
        }
    }
}

static inline Vec lightSpace(const Light *l,Vec p){
    Vec q=p-V(0,0,ground+14);
    return V(RES*.5f+dot(q,l->u),RES*.5f+dot(q,l->v),dot(q,l->d));
}
static inline Vec cameraSpace(Vec p){
    Vec q=screen(p);
    return q*V(NS*2,NS*2,1);
}

// Depth buffered barycentric rasterization. The camera stores the winning
// primitive and barycentrics so normals stay continuous along the bevel.
static void raster(Light *l){
    int w=l?RES:WIDTH*NS,h=l?RES:HEIGHT*NS;
    if(l)for(int i=0;i<w*h;i++)l->z[i]=-FAR;
    else for(int i=0;i<w*h;i++)seen[i].z=-FAR;
    for(int i=0;i<ntri;i++){
        Tri t=triangles[i];
        Vec a=l?lightSpace(l,t.p):cameraSpace(t.p);
        Vec b=l?lightSpace(l,t.p+t.e):cameraSpace(t.p+t.e);
        Vec c=l?lightSpace(l,t.p+t.f):cameraSpace(t.p+t.f);
        Vec lo=vmin(a,vmin(b,c)),hi=vmax(a,vmax(b,c));
        int x0=(int)fmaxf(0,ceilf(lo.x-.501f)),x1=(int)fminf(w-1,floorf(hi.x-.499f));
        int y0=(int)fmaxf(0,ceilf(lo.y-.501f)),y1=(int)fminf(h-1,floorf(hi.y-.499f));
        if(x1<x0||y1<y0)continue;
        Vec e=b-a,f=c-a;
        float det=e.x*f.y-e.y*f.x;
        if(fabsf(det)<1.e-8f)continue;
        float k=1/det;
        for(int y=y0;y<=y1;y++){
            float dy=y+.5f-a.y;
            for(int x=x0;x<=x1;x++){
                float dx=x+.5f-a.x;
                float u=(dx*f.y-dy*f.x)*k,v=(dy*e.x-dx*e.y)*k;
                if(u<-.00001f||v<-.00001f||u+v>1.00001f)continue;
                float z=a.z+u*e.z+v*f.z;
                int index=y*w+x;
                if(l)l->z[index]=fmaxf(z,l->z[index]);
                else if(z>seen[index].z)seen[index]=(Hit){z,i,u,v};
            }
        }
    }
}
static inline float blocker(const Light *l,Vec p){
    Vec q=lightSpace(l,p);
    int x=(int)q.x,y=(int)q.y;
    if(x<0||y<0||x>=RES||y>=RES)return -FAR;
    return l->z[y*RES+x]-q.z;
}
static Vec shade(Vec p,Vec n,Surface mat){
    Vec bumpN=n;
    if(mat.bump>0){
        float z=p.z*(TAU/mat.spacing);
        float striation=sinf(z)+.41f*sinf(2*z);
        Vec tangent=V(0,0,1)-n*n.z;
        bumpN=unit(n+tangent*(mat.bump*striation));
        float seam=.5f+.5f*cosf(z);
        mat.albedo*=1-.9f*mat.bump*seam*seam*(1-n.z*n.z);
    }
    Vec colour=mat.light;
    float sky=0;
    for(int i=0;i<nlights;i++){
        Light *l=lights+i;
        float b=dot(n,l->d);
        if(b<=0)continue;
        float z=blocker(l,p+.22f*n);
        float visible=1-smooth(.08f,.48f,z*b);
        if(l->type==3){
            sky+=l->energy.x*b*visible;
            continue;
        }
        float nl=dot(bumpN,l->d);
        if(nl<=0 || visible==0)continue;
        // Flag the strip above the flat foot. The back reflection belongs
        // on the rim, not in little pools through the upright hole.
        if(l->type==1 && scene==BRACKET && p.z<13)
            visible*=1-.96f*smooth(.74f,.94f,n.z);
        float g=specular(mat.alpha,mat.f0,bumpN,eye,l->d,nl);
        colour+=l->energy*((mat.albedo*(1-mat.f0)+g)*(nl*visible));
    }
    Vec indirect=V(.034f,.048f,.054f)*smooth(-2,14,p.z-ground);
    if(scene==BRACKET)
        colour*=.86f+.14f*smooth(0,17,fabsf(p.y-10)+fabsf(p.z-ground-10));
    return colour+mat.albedo*(indirect+V(.119f,.145f,.158f)*sky);
}
static inline float shadow(Vec p){
    // Contact and key occlusion on a transparent, independent plane.
    float contact=0,cast=0;
    for(int i=0;i<nlights;i++){
        const Light *l=lights+i;
        if(l->type!=0 && l->type!=3)continue;
        float h=blocker(l,p);
        if(h<=0)continue;
        if(l->type==0)cast+=l->energy.x/(1.6f*(1+.021f*h));
        else contact+=l->energy.x*l->d.z/(1+.023f*h);
    }
    return sat(.73f*contact+.65f*cast-.38f*contact*cast);
}
static void samplePixel(int x,int y){
    Vec rgb=ZERO;
    int hits=0,plateHits=0;
    const int pos=y*WIDTH+x;
    for(int j=0;j<NS;j++)for(int k=0;k<NS;k++){
        Hit h=seen[(y*NS+j)*WIDTH*NS+x*NS+k];
        if(h.z<-FAR*.5f)continue;
        const Tri *t=triangles+h.id;
        Vec p=t->p+t->e*h.u+t->f*h.v;
        Vec n=unit(t->n+t->nu*h.u+t->nv*h.v);
        if(dot(n,eye)<0)n=-n;
        rgb+=shade(p,n,material(t->mat,p));
        hits++;
        if(t->mat==PLATE)plateHits++;
    }
    float penumbra=0;
    if(frameNo==0 && scene!=MESHED){
        Vec w=world((x+.5f)*.5f,(y+.5f)*.5f);
        Vec floorPoint=w-eye*((w.z-ground)/eye.z);
        if(fabsf(floorPoint.y)<76 && fabsf(floorPoint.x)<86)penumbra=shadow(floorPoint);
    }
    frame[pos]=(Pixel){rgb/(hits?hits:1),(float)hits/SS,penumbra,(float)plateHits/SS};
}
static void *worker(void *unused){
    (void)unused;
#ifdef __APPLE__
    if(pthread_set_qos_class_self_np(QOS_CLASS_BACKGROUND,0))abort();
#endif
    for(;;){
        int id=atomic_fetch_add(&job,1);
        if(projectShadows){
            if(id>nlights)break;
            raster(id==nlights?NULL:lights+id);
        }else{
            if(id>=HEIGHT)break;
            for(int x=0;x<WIDTH;x++)samplePixel(x,id);
        }
    }
    return NULL;
}

typedef struct {Vec c;float a;} RGBA;
static RGBA image[COUNT];
static inline void over(RGBA *bg,Vec c,float a){
    bg->c=lerp(bg->c,c,a);bg->a=mix(bg->a,1,a);
}
static float tone(float x){
    x=fmaxf(x*.91f,0);
    x=x*(x+.022f)/(x+.043f);
    if(x>.50f)x=1-.50f*expf(1-2*x);
    return x<.0031308f?12.92f*x:1.055f*powf(x,1.f/2.4f)-.055f;
}

// Body and floor are separate premultiplied plates until export. No shadow
// is baked into a hand-off or pasted over the background of the next card.
static unsigned char receiver[COUNT];
static void composite(void){
    for(int y=0;y<HEIGHT;y++)for(int x=0;x<WIDTH;x++){
        int i=y*WIDTH+x;
        Pixel p=frame[i];
        if(p.alpha>0){
            over(image+i,V(tone(p.rgb.x),tone(p.rgb.y),tone(p.rgb.z)),p.alpha);
        }
        if(frameNo || scene==MESHED)continue;
        float u=(float)x/2.f,v=(float)y/2.f;
        float shade=0,w=0;
        for(int j=-3;j<=3;j++)for(int k=-3;k<=3;k++){
            int xx=x+k, yy=y+j;
            if(xx<0 || yy<0 || xx>=WIDTH || yy>=HEIGHT)continue;
            Pixel q=frame[yy*WIDTH+xx];
            float f=1/(1+(j*j+k*k)*.4f);
            shade+=q.shade*f;w+=f;
        }
        float floorY=baseline-ground*up.z;
        float falloff=smooth(86,63,fabsf(u-CX))*smooth(32,24,fabsf(v-floorY));
        float a=sat(shade/(w+.002f))*falloff;
        a*=.58f+.51f*smooth(.05f,.82f,a);
        receiver[i]=(unsigned char)roundf(255*fminf(.875f,a)*smooth(.004f,.025f,a));
    }
}

#include "models.h"

static void output(const char *folder){
    char file[768];
    snprintf(file,sizeof(file),"%s/%s-%02d.raw",folder,names[scene],frameNo);
    FILE *fp=fopen(file,"wb");
    if(!fp){perror(file);exit(1);}
    for(int y=0;y<HEIGHT;y++){
        unsigned char scanline[WIDTH*4]={0};
        for(int x=0;x<WIDTH;x++){
            RGBA a=image[y*WIDTH+x];
            int alpha=(int)roundf(sat(a.a)*255);
            if(alpha>0){
                Vec col=a.c/a.a;
                for(int i=0;i<3;i++)scanline[x*4+i]=(unsigned char)roundf(sat(col[i])*255);
                scanline[x*4+3]=(unsigned char)alpha;
            }
        }
        if(!fwrite(scanline,sizeof(scanline),1,fp))exit(1);
    }
    if(!fwrite(receiver,sizeof(receiver),1,fp)||fclose(fp))exit(1);
    printf("%s: %d triangles\n",file,ntri);fflush(stdout);
}

int main(int argc,char **argv){
    if(argc<2){fprintf(stderr,"studio <folder> [object] [frame]\n");return 1;}
#ifdef __APPLE__
    if(pthread_set_qos_class_self_np(QOS_CLASS_BACKGROUND,0))return 1;
#endif
    enum {threads=3};
    studio();
    int drawn=0;
    for(scene=0;scene<NELEMS(names);scene++){
        if(argc>2&&strcmp(argv[2],names[scene]))continue;
        for(frameNo=0;frameNo<frames[scene];frameNo++){
            if(argc>3 && frameNo!=atoi(argv[3]))continue;
            ntri=0;
            memset(frame,0,sizeof(frame));memset(image,0,sizeof(image));
            memset(receiver,0,sizeof(receiver));
            models();
            projections();
            for(int phase=0;phase<2;phase++){
                projectShadows=!phase;job=0;
                pthread_t pool[threads];
                for(int i=0;i<threads;i++)if(pthread_create(pool+i,NULL,worker,NULL))return 1;
                for(int i=0;i<threads;i++)pthread_join(pool[i],NULL);
            }
            composite();
            annotations();
            output(argv[1]);
            drawn++;
        }
    }
    free(triangles);
    return drawn?0:1;
}

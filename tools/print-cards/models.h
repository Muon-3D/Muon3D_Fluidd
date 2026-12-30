// All dimensions are in a common orthographic stage. X runs across the
// card, Y into the scene, Z up from the table. Positions are at 1x.
static void oval(Vec o,Vec size,float pitch,float tilt,float turn,int mat){
    enum {N=40,M=24};
    Vec p[M+1][N];
    for(int j=0;j<=M;j++){
        float v=PI*((float)j/M-.5f);
        for(int i=0;i<N;i++){
            float a=TAU*i/N;
            Vec q=size*V(cosf(a)*cosf(v),sinf(a)*cosf(v),sinf(v));
            p[j][i]=o+rz(ry(rx(q,pitch),tilt),turn);
        }
    }
    sheet(N,M+1,p,1,mat);
}

// Fluted, open, single-wall vessel. The motion turns one flute pitch.
static float flute(float t,float a){
    float base=.193f+.127f*expf(-17*(t-.323f)*(t-.323f))+.024f*smooth(.78f,1,t);
    float phase=14*(a+.445f*turn+1.89f*t-.21f*t*t);
    float wave=cosf(phase)-.09f*cosf(2*phase);
    return base*(1+.102f*wave)-.014f*expf(-85*t);
}
static Vec vesselPoint(Vec o,float height,float t,float angle,float inset){
    float r=height*flute(t,angle)-inset;
    return o+V(r*cosf(angle),r*sinf(angle),t*height);
}
static void vessel(void){
    enum {N=196,M=60};
    const float h=61.5f,thick=1.95f;
    Vec p[M+1][N];
    for(int side=0;side<2;side++){
        for(int j=0;j<=M;j++){
            float t=((float)j/M)*.994f;
            for(int i=0;i<N;i++)
                p[j][i]=vesselPoint(ZERO,h,t,TAU*i/N,side*thick);
        }
        sheet(N,M+1,p,1,PEARL);
    }
    for(int j=0;j<=8;j++){
        float alpha=PI*j/8;
        for(int i=0;i<N;i++){
            float a=TAU*i/N;
            p[j][i]=vesselPoint(ZERO,h,.994f+.006f*sinf(alpha),a,thick*.5f*(1-cosf(alpha)));
        }
    }
    sheet(N,9,p,1,PEARL);
    for(int i=0;i<N;i++)tri(ZERO,p[8][i]*V(1,1,0),p[8][(i+1)%N]*V(1,1,0),CORE);
}
static Vec pet(Vec v){
    return V(36,-7,0)+rz(v,-.44f);
}
static Vec head(Vec v){
    Vec pivot=V(0,-3,40);
    return pet(pivot+ry(rx(v-pivot,-.086f),.116f));
}
// Small sitting desktop rabbit. The inside of each ear is concave.
static void ear(int sign){
    enum {N=40,M=40};
    Vec p[M+1][N];
    for(int j=0;j<=M;j++){
        float t=(float)j/M;
        float w=6.75f*powf(fmaxf(.0001f,1-(2*t-1)*(2*t-1)),.52f)*(.90f+.19f*t);
        for(int i=0;i<N;i++){
            float a=TAU*i/N,x=w*cosf(a);
            float dent=4.57f*smooth(.1f,.35f,t)*smooth(.94f,.75f,t)*smooth(.95f,.38f,fabsf(cosf(a)));
            float y=.61f*w*sinf(a)+(sinf(a)<0?dent:0);
            Vec q=V(x,y,t*(sign>0?36:33));
            Vec start=V(7.45f*sign,0,48);
            p[j][i]=head(start+ry(rx(q,-.15f),sign*(sign>0?.28f:.47f)));
        }
    }
    sheet(N,M+1,p,1,CHALK);
}
static void rabbit(void){
    // Haunches, paws and a round tail.
    oval(pet(V(17,11,11)),V(7,7,7),0,0,0,CHALK);
    oval(pet(V(0,3,20)),V(18,15,20),.32f,0,-.44f,CHALK);
    for(int i=-1;i<=1;i+=2){
        oval(pet(V(12*i,1,11)),V(9,12,11),.08f,0,-.44f,CHALK);
        oval(pet(V(9*i,-9,5)),V(7.5f,11,5.3f),0,0,-.44f+i*.22f,CHALK);
        oval(pet(V(9*i,-10,19)),V(4.6f,5.3f,10),-.22f,.18f*i,-.44f,CHALK);
        ear(i);
    }
    // A rounded head and small glossy insets. Both eyes are modelled.
    oval(head(V(0,-3,40)),V(22,18,18.6f),-.086f,.116f,-.44f,CHALK);
    for(int i=-1;i<=1;i+=2)
        oval(head(V(9.8f*i,-18.84f,41)),V(2.31f,1.79f,2.83f),-.086f,.116f,-.44f+i*.33f,PUPIL);
    oval(head(V(0,-20.73f,37.7f)),V(1.9f,1.0f,1.23f),0,0,-.44f,PUPIL);
}
static void stage(void){
    // Bevelled, low profile build plate.
    Vec p[5][8];
    for(int j=0;j<5;j++){
        float w=(j==0||j==4)?48.4f:49.3f;
        float z=j==0?0:j==1?.7f:j==2?2.5f:j==3?3.38f:4;
        for(int i=0;i<8;i++)p[j][i]=rz(V((i%2?1:-1)*(w-4.3f),-w,z),.58f+(i/2)*PI*.5f);
    }
    for(int j=0;j<4;j++)for(int i=0;i<8;i++){
        int k=(i+1)%8;
        quad(p[j][i],p[j][k],p[j+1][k],p[j+1][i],j==2?LIP:PLATE);
    }
    for(int i=0;i<8;i++)tri(V(0,0,4),p[4][i],p[4][(i+1)%8],PLATE);
}

// A 40 x 40 mounting bracket, 34 deep, with a 10 mm outside bend.
// Both faces are annuli between a round hole and an end-rounded plate.
// Shared cross-sections run continuously from the foot through the elbow.
enum {FACE,LEFT_FOOT,RIGHT_FOOT};
static const float thick=5.6f, radius=10, halfWidth=20, bevel=.89f;
static float yaw;
typedef struct {Vec origin; float scale; int mat;} Bracket;
static const Bracket hero={ZERO,1.9f,JADE};
typedef struct {float x1,x2,h,r1,r2,holeX,holeY,holeR;} Plate;
static const Plate plate[]={
    {-20,20,30,8,8,0,15.9f,8.0f},
    {-20,0,24,6,0,-10,14.2f,3.75f},
    {0,20,24,0,6,10,14.2f,3.75f}
};
static Vec orient(Bracket br,Vec p){return br.origin+rz(p,yaw)*br.scale;}
static Vec part(Bracket br,int face,float u,float v,float t){
    Vec p=face==FACE?V(u,17-t,v+radius):V(u,17-radius-v,t);
    return orient(br,p);
}
static Vec arcPoint(Bracket br,float u,float a,float t){
    return orient(br,V(u,17-radius+(radius-t)*sinf(a),radius-(radius-t)*cosf(a)));
}
// Six segments around a panel. Inset only material edges, never the join.
static Vec rim(Plate p,int section,float s,float off){
    float r1=fmaxf(p.r1-off,0),r2=fmaxf(p.r2-off,0);
    float l=p.x1+(p.r1?off:0),r=p.x2-(p.r2?off:0),h=p.h-off;
    float a=PI*.5f*s;
    switch(section){
    case 0:return V(mix(l,r,s),0,0);
    case 1:return V(r,(h-r2)*s,0);
    case 2:return V(r-r2+r2*cosf(a),h-r2+r2*sinf(a),0);
    case 3:return V(mix(r-r2,l+r1,s),h,0);
    case 4:return V(l+r1-r1*sinf(a),h-r1+r1*cosf(a),0);
    default:return V(l,(h-r1)*(1-s),0);
    }
}
enum {BEVEL_N=5,SECTIONS=2*(BEVEL_N+1),EDGE_N=24};
static void rounded(float *offset,float *t,int j){
    int bottom=j<=BEVEL_N;
    float a=(bottom?j:SECTIONS-1-j)*PI/(BEVEL_N*2);
    *offset=bevel*(1-sinf(a));
    *t=bottom?bevel*(1-cosf(a)):thick-bevel*(1-cosf(a));
}
static void panel(Bracket br,int face){
    Plate shape=plate[face];
    Vec centre=V(shape.holeX,shape.holeY,0);
    for(int s=0;s<6;s++){
        if((s==2&&!shape.r2)||(s==4&&!shape.r1))continue;
        Vec inner[SECTIONS][EDGE_N+1],outer[SECTIONS][EDGE_N+1];
        for(int j=0;j<SECTIONS;j++){
            float offset,t;rounded(&offset,&t,j);
            for(int i=0;i<=EDGE_N;i++){
                float f=(float)i/EDGE_N;
                Vec edge=rim(shape,s,f,offset);
                Vec hole=centre+unit(rim(shape,s,f,bevel)-centre)*(shape.holeR+offset);
                outer[j][i]=part(br,face,edge.x,edge.y,t);
                inner[j][i]=part(br,face,hole.x,hole.y,t);
            }
            if(j==0 || j==SECTIONS-1) for(int i=0;i<EDGE_N;i++)
                quad(inner[j][i],inner[j][i+1],outer[j][i+1],outer[j][i],br.mat);
        }
        sheet(EDGE_N+1,SECTIONS,inner,0,br.mat);
        if(s!=0 && !(s==1&&!shape.r2) && !(s==5&&!shape.r1))
            sheet(EDGE_N+1,SECTIONS,outer,0,br.mat);
    }
}
static void bracket(Bracket br){
    for(int i=0;i<3;i++)panel(br,i);
    Vec elbow[2][EDGE_N+1];
    for(int side=-1;side<=1;side+=2){
        Vec end[SECTIONS][EDGE_N+1];
        for(int j=0;j<SECTIONS;j++){
            float offset,t;rounded(&offset,&t,j);
            for(int i=0;i<=EDGE_N;i++){
                float a=PI*.5f*i/EDGE_N;
                end[j][i]=arcPoint(br,side*(halfWidth-offset),a,t);
                if(j==0||j==SECTIONS-1)elbow[side==1][i]=end[j][i];
            }
            if(side==1 && (j==0||j==SECTIONS-1)){
                for(int i=0;i<=EDGE_N;i++)
                    elbow[0][i]=arcPoint(br,offset-halfWidth,PI*.5f*i/EDGE_N,t);
                sheet(EDGE_N+1,2,elbow,0,br.mat);
            }
        }
        sheet(EDGE_N+1,SECTIONS,end,0,br.mat);
    }
}

static void models(void){
    ground=0;
    yaw=-.63f;
    turn=frames[scene]==1?0:(float)frameNo/(frames[scene]-1);
    switch(scene){
    case BRACKET:{
        Bracket moving=hero;
        if(frameNo)moving.scale=1.36f;
        yaw+=.56f*turn;
        bracket(moving);
        break;
    }
    case RABBIT:
        rabbit();
        // Rotate the complete model and all its normals about the feet.
        for(int i=0;i<ntri;i++){
            Tri *t=triangles+i;
            float a=.98f*turn;
            t->p=rz(t->p-V(36,-7,0),a)*.665f;
            t->e=rz(t->e,a)*.665f;t->f=rz(t->f,a)*.665f;
            t->n=rz(t->n,a);t->nu=rz(t->nu,a);t->nv=rz(t->nv,a);
        }
        break;
    case VASE:vessel();break;
    case DECK:stage();break;
    case MESHED:{
        Bracket net=hero;net.mat=MESH;bracket(net);break;
    }
    }
}

// Plot the CAD marks directly from the model, in the same projection as the
// rays. Thin lines get a dark keyline so the same PNG works on a pale plate.
enum Mark {EDGE, HIDDEN, MESH_EDGE, DIM, EXT, CENTRE, GRID};
#define XY(x,y) V(x,y,0)
static float keyline[COUNT],stroke[COUNT],emphasis[COUNT];
static void line(Vec a,Vec b,float width,enum Mark type){
    a.z=b.z=0;
    float margin=width*2+1;
    int x0=clamp(floorf(2*fminf(a.x,b.x)-margin),0,WIDTH);
    int y0=clamp(floorf(2*fminf(a.y,b.y)-margin),0,HEIGHT);
    int x1=clamp(ceilf(2*fmaxf(a.x,b.x)+margin),0,WIDTH);
    int y1=clamp(ceilf(2*fmaxf(a.y,b.y)+margin),0,HEIGHT);
    Vec axis=b-a;
    float d2=fmaxf(dot(axis,axis),1.e-7f);
    for(int y=y0;y<y1;y++)for(int x=x0;x<x1;x++){
        Vec p=XY((x+.5f)*.5f,(y+.5f)*.5f);
        float t=sat(dot(p-a,axis)/d2);
        float dist=norm(p-a-axis*t);
        float main=sat(.5f+width-2*dist);
        float surround=sat(1.57f+width-2*dist);
        if(!surround)continue;
        RGBA *surface=image+y*WIDTH+x;
        float coverage=1;
        
        if(type==GRID){
            if(frame[y*WIDTH+x].ink>.5f)over(surface,V(.81f,.92f,.93f),.22f*main);
        }else if(type==MESH_EDGE){
            over(surface,V(.54f,.98f,.96f),.93f*main);
        }else{
            float fade=type==HIDDEN?.35f:type==EXT?.63f:type==CENTRE?.69f:1;
            float k=fade*coverage;
            int idx=y*WIDTH+x;
            keyline[idx]=fmaxf(keyline[idx],.75f*surround*k);
            stroke[idx]=fmaxf(stroke[idx],main*k);
            if(type==EDGE)emphasis[idx]=1;
        }
    }
}
static Vec toPixel(Bracket br,int face,Vec uv,float t){
    return screen(part(br,face,uv.x,uv.y,t));
}
static void edge(Vec a,Vec b,int mesh,float width){
    line(a,b,width*(mesh?1.32f:1),MESH_EDGE);
}
static void paths(Bracket br,int mesh){
    float w=mesh?1.52f:1.04f;
    for(int f=0;f<3;f++){
        Plate p=plate[f];
        Vec origin=XY(p.holeX,p.holeY);
        int index=0;
        for(int s=0;s<6;s++){
            int isJoin=!s||(!p.r2&&s==1)||(!p.r1&&s==5);
            if((!p.r2&&s==2)||(!p.r1&&s==4))continue;
            int count=mesh?(f==0?(s==0||s==3?4:3):2):((s==2||s==4)?14:9);
            for(int i=0;i<count;i++,index++){
                Vec u=rim(p,s,(float)i/count,.12f),v=rim(p,s,(float)(i+1)/count,.12f);
                Vec a=toPixel(br,f,u,thick),b=toPixel(br,f,v,thick);
                Vec aa=toPixel(br,f,u,0),bb=toPixel(br,f,v,0);
                Vec c=toPixel(br,f,origin+unit(u-origin)*p.holeR,thick);
                Vec d=toPixel(br,f,origin+unit(v-origin)*p.holeR,thick);
                if(!isJoin||s==0)edge(a,b,mesh,w);
                if(mesh){
                    edge(c,d,1,1.2f);
                    edge(a,c,1,.85f);edge(b,c,1,.77f);
                }
                int visible=s>=1 && s<=4;
                if(!isJoin && visible){
                    edge(aa,bb,mesh,w);
                    if(i==0||mesh)edge(a,aa,mesh,.61f);
                    if(mesh && (index%2==0))edge(a,bb,mesh,.59f);
                }else if(!mesh&&s!=0 && !isJoin)line(aa,bb,.73f,HIDDEN);
            }
        }
        if(!mesh){
            for(int i=0;i<64;i++){
                float a=i*TAU/64,b=(i+1)*TAU/64;
                Vec u=origin+XY(cosf(a),sinf(a))*p.holeR,v=origin+XY(cosf(b),sinf(b))*p.holeR;
                line(toPixel(br,f,u,0),toPixel(br,f,v,0),.85f,HIDDEN);
                line(toPixel(br,f,u,thick),toPixel(br,f,v,thick),1.22f,EDGE);
            }
        }
    }
    for(int side=-1;side<=1;side+=2){
        int count=mesh?3:16;
        for(int i=0;i<count;i++){
            float a=PI*.5f*i/count,b=PI*.5f*(i+1)/count;
            Vec p=screen(arcPoint(br,20*side,a,thick)),q=screen(arcPoint(br,20*side,b,thick));
            edge(p,q,mesh,w);
            if(side>0){
                Vec r=screen(arcPoint(br,20,a,0)),s=screen(arcPoint(br,20,b,0));
                edge(r,s,mesh,w);
                if(mesh||!i)edge(p,r,mesh,w);
            }
        }
    }
    if(mesh)for(int i=-2;i<2;i++)
        edge(screen(arcPoint(br,i*10,0,thick)),screen(arcPoint(br,(i+1)*10,PI*.5f,thick)),1,.62f);
}

static void annotations(void){
    if(scene==MESHED)paths(hero,1);
    if(scene==DECK){
        for(int d=0;d<=1;d++)for(int i=-4;i<=4;i++){
            Vec a=V(i*10,-49,4),b=V(i*10,49,4);
            if(d){a=a.yxz;b=b.yxz;}
            line(screen(rz(a,.58f)),screen(rz(b,.58f)),.53f,GRID);
        }
    }
}

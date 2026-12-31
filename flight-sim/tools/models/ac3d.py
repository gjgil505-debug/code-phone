"""Read AC3D files (FlightGear) into numpy triangles in game axes: x right, y up, z aft."""
import shlex, numpy as np, math
def read(path):
    L=[x.rstrip('\r') for x in open(path,errors='replace',newline='').read().split('\n')]; i=0; mats=[]; objs=[]
    while i<len(L) and not L[i].startswith('OBJECT'):
        if L[i].startswith('MATERIAL'):
            t=shlex.split(L[i]); g=lambda k,n:[float(x) for x in t[t.index(k)+1:t.index(k)+1+n]]
            mats.append(dict(name=t[1],rgb=g('rgb',3),emis=g('emis',3),spec=g('spec',3),shi=g('shi',1)[0],trans=g('trans',1)[0]))
        i+=1
    def obj(i,M,parent):
        o=dict(name='',tex=None,verts=np.zeros((0,3)),surfs=[],crease=45.0,rep=(1,1),off=(0,0),parent=parent); loc=np.zeros(3); rot=np.eye(3); i+=1
        while True:
            ln=L[i]; k=ln.split(' ',1)[0]
            if k=='name': o['name']=ln[5:].strip().strip('"')
            elif k=='data':
                n=int(ln.split()[1]); i+=1; c=len(L[i])
                while c<n: i+=1; c+=1+len(L[i])
            elif k=='texture': o['tex']=ln.split(' ',1)[1].strip().strip('"')
            elif k=='texrep': o['rep']=tuple(map(float,ln.split()[1:3]))
            elif k=='texoff': o['off']=tuple(map(float,ln.split()[1:3]))
            elif k=='crease': o['crease']=float(ln.split()[1])
            elif k=='loc': loc=np.array(list(map(float,ln.split()[1:4])))
            elif k=='rot': rot=np.array(list(map(float,ln.split()[1:10]))).reshape(3,3).T
            elif k=='numvert':
                n=int(ln.split()[1]); o['verts']=np.array([list(map(float,L[i+1+j].split()[:3])) for j in range(n)]).reshape(-1,3); i+=n
            elif k=='numsurf':
                n=int(ln.split()[1]); i+=1
                for _ in range(n):
                    while not L[i].startswith('SURF'): i+=1
                    fl=int(L[i].split()[1],16); i+=1; mt=0
                    if L[i].startswith('mat'): mt=int(L[i].split()[1]); i+=1
                    r=int(L[i].split()[1]); rf=[L[i+1+j].split() for j in range(r)]; i+=1+r
                    if (fl&15)==0 and r>=3: o['surfs'].append((mt,fl,[(int(a[0]),float(a[1]),float(a[2])) for a in rf]))
                i-=1
            elif k=='kids':
                n=int(ln.split()[1]); W=(M[0]@rot,M[0]@loc+M[1]); o['w']=o['verts']@W[0].T+W[1]
                if len(o['surfs']): objs.append(o)
                i+=1
                for _ in range(n):
                    while i<len(L) and not L[i].startswith('OBJECT'): i+=1
                    if i>=len(L): return i
                    i=obj(i,W,o['name'] or parent)
                return i
            i+=1
    obj(i,(np.eye(3),np.zeros(3)),'')
    return mats,objs
def tri(o):
    """-> list of (mat, two_sided, P[n,3,3], N[n,3,3], UV[n,3,2]) with crease-angle smoothing"""
    w=o['w']; W=np.stack([-w[:,2],w[:,1],w[:,0]],1); F=[];
    key={}; vid=np.array([key.setdefault(tuple(np.round(p,4)),len(key)) for p in W]) if len(W) else np.zeros(0,int)
    for mt,fl,rf in o['surfs']:
        P=W[[a[0] for a in rf]]; n=np.zeros(3)
        for a in range(len(P)): p,q=P[a],P[(a+1)%len(P)]; n+=np.cross(p,q)
        l=np.linalg.norm(n)
        if l<1e-12: continue
        F.append((mt,fl,rf,P,n/l,l))
    adj={}
    for fi,f in enumerate(F):
        for a in f[2]: adj.setdefault(vid[a[0]],[]).append(fi)
    c=math.cos(math.radians(min(max(o['crease'],1),89))); out={}
    for fi,(mt,fl,rf,P,n,l) in enumerate(F):
        N=[]
        for a in rf:
            if fl&16:
                s=np.zeros(3)
                for g in adj[vid[a[0]]]:
                    if F[g][1]&16 and F[g][4]@n>=c: s+=F[g][4]*F[g][5]
                k=np.linalg.norm(s); N.append(s/k if k>0 else n)
            else: N.append(n)
        uv=[(a[1]*o['rep'][0]+o['off'][0],a[2]*o['rep'][1]+o['off'][1]) for a in rf]; b=out.setdefault((mt,bool(fl&32)),([],[],[]))
        for a in range(1,len(rf)-1):
            for q in (0,a,a+1): b[0].append(P[q]); b[1].append(N[q]); b[2].append(uv[q])
    return [(k[0],k[1],np.array(v[0],'f4'),np.array(v[1],'f4'),np.array(v[2],'f4')) for k,v in out.items()]

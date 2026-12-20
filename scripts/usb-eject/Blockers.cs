using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32.SafeHandles;

// Read-only, best-effort diagnostics for the current desktop session. The PnP
// manager is always authoritative, including when protected handles are hidden.
internal sealed class Blockers {
    [DllImport("ntdll.dll")] static extern int NtQuerySystemInformation(int kind, IntPtr buffer, int size, out int required);
    [DllImport("kernel32.dll")] static extern SafeFileHandle OpenProcess(int access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool DuplicateHandle(SafeFileHandle source, IntPtr handle, IntPtr self,
        out SafeFileHandle copy, int access, bool inherit, int options);
    [DllImport("kernel32.dll")] static extern int GetFileType(SafeFileHandle file);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
    static extern uint GetFinalPathNameByHandle(SafeFileHandle file, StringBuilder buffer, int size, int flags);
    [DllImport("kernel32.dll")] static extern bool ProcessIdToSessionId(int pid,out int session);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode)]
    static extern bool QueryFullProcessImageName(SafeFileHandle p, int flags, StringBuilder text, ref int size);
    readonly HashSet<int> users = new HashSet<int>();
    volatile bool done, stop;

    // SystemExtendedHandleInformation, x64 only. Derive the file type index from
    // our own executable handle instead of assuming a particular Windows build.
    void Scan(UsbTarget target) {
        var self = Process.GetCurrentProcess(); int session=self.SessionId;
        var size = 8*1024*1024;
        IntPtr buffer = IntPtr.Zero;
        try {
            using(var sample = File.OpenRead(self.MainModule.FileName)) {
                while(true) {
                    if(size>128*1024*1024) return;
                    buffer = Marshal.AllocHGlobal(size);
                    int required;
                    int rc=NtQuerySystemInformation(64,buffer,size,out required);
                    if(rc==0) break;
                    if(rc!=unchecked((int)0xc0000004)) return;
                    Marshal.FreeHGlobal(buffer);
                    buffer=IntPtr.Zero;
                    size=Math.Max(required+1048576,size*2);
                }
                long count=Marshal.ReadInt64(buffer);
                if(count<1 || count>(size-16)/40) return;
                short fileType=0;
                for(int i=16;i<16+count*40;i+=40) {
                    if(Marshal.ReadInt64(buffer,i+8)==self.Id && Marshal.ReadIntPtr(buffer,i+16)==sample.SafeFileHandle.DangerousGetHandle()) {
                        fileType=Marshal.ReadInt16(buffer,i+30);
                        break;
                    }
                }
                if(fileType==0) return;
                var byPid=new Dictionary<int,List<IntPtr>>();
                for(int i=16;i<16+count*40;i+=40) {
                    if(Marshal.ReadInt16(buffer,i+30)!=fileType) continue;
                    int pid=Marshal.ReadInt32(buffer,i+8);
                    if(pid<=4 || pid==self.Id) continue;
                    List<IntPtr> entries;
                    if(!byPid.TryGetValue(pid,out entries)) byPid.Add(pid,entries=new List<IntPtr>());
                    entries.Add(Marshal.ReadIntPtr(buffer,i+16));
                }
                // A remote or busy file may block one query. Other processes
                // must still be inspected before the diagnostic deadline.
                Parallel.ForEach(byPid,new ParallelOptions{MaxDegreeOfParallelism=8},item=>{
                    var name=new StringBuilder(1024);
                    if(stop) return;
                    int owner;
                    if(!ProcessIdToSessionId(item.Key,out owner) || owner!=session) return;
                    using(var process=OpenProcess(0x1040,false,item.Key)) {
                        int length=name.Capacity;
                        if(!process.IsInvalid && QueryFullProcessImageName(process,0,name,ref length)
                            && name.ToString().StartsWith(target.Root,StringComparison.OrdinalIgnoreCase)) {
                            lock(users) users.Add(item.Key);
                            return;
                        }
                        if(process.IsInvalid) return;
                        foreach(var h in item.Value) {
                            if(stop) return;
                            SafeFileHandle file;
                            if(!DuplicateHandle(process,h,new IntPtr(-1),out file,0,false,0)) continue;
                            using(file) {
                                if(GetFileType(file)!=1) continue;
                                uint n=GetFinalPathNameByHandle(file,name,name.Capacity,9);
                                if(n>=target.Volume.Length && n<name.Capacity &&
                                    name.ToString(0,target.Volume.Length).Equals(target.Volume,StringComparison.OrdinalIgnoreCase)) {
                                    lock(users) users.Add(item.Key);
                                    break;
                                }
                            }
                        }
                    }
                });
                done=true;
            }
        } catch(Exception) { /* Never infer safe removal from a missing result. */ }
        finally {if(buffer!=IntPtr.Zero) Marshal.FreeHGlobal(buffer);}
    }
    internal static int[] Find(UsbTarget target,out bool partial) {
        var scan=new Blockers();
        var t=new Thread(()=>scan.Scan(target)){IsBackground=true};
        t.Start();
        t.Join(2400);
        scan.stop=true;
        partial=!scan.done;
        lock(scan.users) {
            var result=new int[scan.users.Count];
            scan.users.CopyTo(result);
            return result;
        }
    }
}

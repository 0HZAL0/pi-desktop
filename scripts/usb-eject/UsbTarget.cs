using System;
using System.IO;
using System.Management;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

internal sealed class UsbTarget {
    [DllImport("kernel32.dll")] static extern uint GetLogicalDrives();
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern bool GetVolumeNameForVolumeMountPoint(string root, StringBuilder guid, int size);
    [DllImport("kernel32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
    static extern SafeFileHandle CreateFile(string file, uint access, uint share, IntPtr sa, int open, uint flags, IntPtr template);
    [DllImport("kernel32.dll", SetLastError=true)]
    static extern bool DeviceIoControl(SafeFileHandle file, uint code, IntPtr input, uint inputSize, [Out] uint[] output, uint size, out uint written, IntPtr overlapped);
    [DllImport("cfgmgr32.dll", CharSet=CharSet.Unicode)]
    static extern int CM_Locate_DevNodeW(out uint node, string id, int flags);
    [DllImport("cfgmgr32.dll")] static extern int CM_Get_Parent(out uint parent, uint node, int flags);
    [DllImport("cfgmgr32.dll")] static extern int CM_Get_Sibling(out uint sibling, uint node, int flags);
    [DllImport("cfgmgr32.dll")] static extern int CM_Get_Child(out uint child, uint node, int flags);
    [DllImport("cfgmgr32.dll")] static extern int CM_Get_DevNode_Status(out uint status, out uint problem, uint node, int flags);
    [DllImport("cfgmgr32.dll", CharSet=CharSet.Unicode)]
    static extern int CM_Get_Device_IDW(uint node, StringBuilder id, int size, int flags);
    [DllImport("cfgmgr32.dll", CharSet=CharSet.Unicode)]
    static extern int CM_Request_Device_EjectW(uint node, out int veto, StringBuilder name, int size, int flags);
    internal readonly string Root, Volume, Disk, Parent;
    readonly uint node, number;
    static string VolumeId(string root) {
        var text = new StringBuilder(128);
        return GetVolumeNameForVolumeMountPoint(root,text,text.Capacity) ? text.ToString() : null;
    }
    SafeFileHandle Open() {
        return CreateFile(@"\\.\" + Root.Substring(0,2),0,7,IntPtr.Zero,3,0,IntPtr.Zero);
    }
    uint DiskNumber() {
        uint n;
        var result = new uint[3];
        using(var h = Open()) {
            // IOCTL_STORAGE_GET_DEVICE_NUMBER
            if(h.IsInvalid || !DeviceIoControl(h,0x2d1080,IntPtr.Zero,0,result,12,out n,IntPtr.Zero)
                || n != 12 || result[0] != 7) throw new IOException("无法识别 U 盘所在的物理磁盘。");
        }
        return result[1];
    }
    internal UsbTarget(string path) {
        Root = Path.GetPathRoot(Path.GetFullPath(path)).ToUpperInvariant();
        if(Root.Length != 3 || Root == Path.GetPathRoot(Environment.SystemDirectory).ToUpperInvariant()
            || (Volume = VolumeId(Root)) == null) throw new IOException("请从目标 U 盘运行此工具。");
        number = DiskNumber();
        using(var query = new ManagementObjectSearcher("SELECT PNPDeviceID,Partitions FROM Win32_DiskDrive WHERE Index=" + number))
        using(var disks = query.Get()) {
            foreach(ManagementObject disk in disks) using(disk) {
                if(Disk != null || Convert.ToInt32(disk["Partitions"]) != 1)
                    throw new IOException("无法安全区分多个分区，请通过 Windows 弹出。");
                Disk = disk["PNPDeviceID"] as string;
            }
        }
        uint dev, first, sibling, status, problem;
        var id = new StringBuilder(512);
        // Only a dedicated removable USB parent with exactly one storage child.
        if(String.IsNullOrEmpty(Disk) || CM_Locate_DevNodeW(out dev,Disk,0)!=0
            || CM_Get_Parent(out node,dev,0)!=0 || CM_Get_Device_IDW(node,id,id.Capacity,0)!=0
            || !id.ToString().StartsWith(@"USB\VID_",StringComparison.OrdinalIgnoreCase)
            || CM_Get_DevNode_Status(out status,out problem,node,0)!=0 || (status & 0x4000)==0
            || CM_Get_Child(out first,node,0)!=0 || first!=dev || CM_Get_Sibling(out sibling,dev,0)!=13)
            throw new IOException("未识别到可独立弹出的 USB 存储设备，请通过 Windows 安全弹出。");
        Parent = id.ToString();
    }
    internal void Verify() {
        var now = new UsbTarget(Root);
        if(now.Volume!=Volume || now.number!=number || now.Disk!=Disk || now.Parent!=Parent || now.node!=node)
            throw new IOException("设备或盘符已变化，已取消弹出。");
    }
    internal string Request() {
        Verify();
        var reason = new StringBuilder(260);
        int veto;
        int code = CM_Request_Device_EjectW(node,out veto,reason,reason.Capacity,0);
        if(code!=0) {
            string hint=veto==5?"仍有文件或目录被占用，请关闭相关窗口。":
                veto==12?"权限不足，请使用 Windows 安全弹出。":"请检查正在访问该盘的程序。";
            return "Windows 拒绝弹出（代码 " + code + "，原因 " + veto + "）。"+hint;
        }
        for(int i=0;i<60;i++) {
            uint mask=GetLogicalDrives();
            if(mask!=0 && (mask & (1u<<(Root[0]-'A')))==0 && VolumeId(Root)==null && !Directory.Exists(Root)) return null;
            Thread.Sleep(150);
        }
        throw new IOException("Windows 已接收请求，但尚未确认设备离线。请在系统中核实后再拔出。");
    }
}

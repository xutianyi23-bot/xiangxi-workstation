import AppKit

// Finder background in points. Export both 1× and 2× for dmgbuild's HiDPI TIFF.
let arguments = CommandLine.arguments
precondition(arguments.count == 4, "InstallerArt <output directory> <app name> <version>")
let destination = URL(fileURLWithPath: arguments[1])
let title = arguments[2]
let version = arguments[3]
let width = 680
let height = 398

func color(_ hex: Int, alpha: CGFloat = 1) -> NSColor {
    NSColor(srgbRed: CGFloat((hex >> 16) & 255) / 255, green: CGFloat((hex >> 8) & 255) / 255,
            blue: CGFloat(hex & 255) / 255, alpha: alpha)
}
func text(_ string: String, center: CGFloat, top: CGFloat, size: CGFloat, weight: NSFont.Weight, ink: NSColor) {
    let attributes: [NSAttributedString.Key:Any] = [.font:NSFont.systemFont(ofSize:size,weight:weight),.foregroundColor:ink]
    let rect=(string as NSString).size(withAttributes:attributes)
    let point=NSPoint(x:center-rect.width/2,y:CGFloat(height)-top-rect.height)
    (string as NSString).draw(at:point, withAttributes:attributes)
}
func draw(_ scale: Int) throws {
    guard let bitmap=NSBitmapImageRep(bitmapDataPlanes:nil,pixelsWide:width*scale,pixelsHigh:height*scale,
        bitsPerSample:8,samplesPerPixel:4,hasAlpha:true,isPlanar:false,colorSpaceName:.deviceRGB,
        bytesPerRow:0,bitsPerPixel:0),let drawing=NSGraphicsContext(bitmapImageRep:bitmap) else {fatalError("No bitmap context")}
    bitmap.size=NSSize(width:width,height:height)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current=drawing
    let context=drawing.cgContext
    context.scaleBy(x:CGFloat(scale),y:CGFloat(scale))
    let bounds=NSRect(x:0,y:0,width:width,height:height)
    NSGradient(starting:color(0xF4F1FB),ending:color(0xFCFBFD))!.draw(in:bounds,angle:90)
    let main=color(0x30255C)
    let muted=color(0x675C83)
    for center in [165.0,515.0] {
        let ring=NSBezierPath(ovalIn:NSRect(x:center-77,y:CGFloat(height)-194-77,width:154,height:154))
        color(0xFFFFFF,alpha:0.88).setFill()
        ring.fill()
        color(0xE8E3F3).setStroke()
        ring.lineWidth=1
        ring.stroke()
    }
    text(title,center:340,top:27,size:28,weight:.semibold,ink:main)
    text("将左侧应用拖到右侧的「应用程序」文件夹", center:340,top:73,size:15,weight:.regular,ink:muted)
    let arrow=NSBezierPath()
    arrow.move(to:NSPoint(x:289,y:204))
    arrow.line(to:NSPoint(x:388,y:204))
    arrow.move(to:NSPoint(x:371,y:221))
    arrow.line(to:NSPoint(x:388,y:204))
    arrow.line(to:NSPoint(x:371,y:187))
    arrow.lineCapStyle = .round
    arrow.lineJoinStyle = .round
    arrow.lineWidth=4.5
    color(0x67549A).setStroke()
    arrow.stroke()
    for x in [266,277] {
        color(0xE58978).setFill()
        NSBezierPath(ovalIn:NSRect(x:x,y:201,width:6,height:6)).fill()
    }
    text("版本 "+version+"     ·     macOS 13 或更高版本     ·     Apple 芯片与 Intel",center:340,top:343,size:13,weight:.regular,ink:muted)
    NSGraphicsContext.restoreGraphicsState()
    let name=scale==1 ? "installer.png" : "installer@2x.png"
    try bitmap.representation(using:.png,properties:[:])!.write(to:destination.appendingPathComponent(name))
}
try draw(1)
try draw(2)
